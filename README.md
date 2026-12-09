# Holoforge — 3D VR Simulation Lab

Bilingual (Arabic/English) platform for building, editing and experiencing 3D simulation projects, with a Laravel 12 + MySQL backend.
The Aura Mall facade lighting lab is the first sample project and the first module (`lighting`).

open the System structure documentation [here](./Holoforge_Libraries_Technical_Report.md)

**Current state:** the backend (database, revision engine, v1→v2 migration, REST API, queue) exists and is testable.
The first part of the web client exists (`apps/web`, the Environment Builder shell and 2D plan view, see below); the rest of the client is still to come. You can also drive the API with `curl`/Postman or `tools/e2e.sh`.

```
apps/api/            Laravel 12 API: SQL schema, migrations, revision engine, controllers, routes, jobs
apps/web/            Vite + TypeScript client: Environment Builder shell and 2D plan view (Step 2)
packages/plan-kernel/ pure TypeScript plan geometry: rooms, validation, walls (no browser, no three.js)
packages/schema/     JSON Schema v2, v1→v2 migrator, validator (TypeScript, Vitest) + shared fixtures
packages/i18n/       AR/EN catalogs + CI parity check
workers/export/      (Phase 6) glTF-Transform / Blender export workers — not implemented yet
tools/               test-all.sh, e2e.sh, smoke.sh, bootstrap-api.sh, backup.sh, db/ (apply.php, seed.sql, bench.sql)
infra/               php Dockerfile, nginx, MySQL config, Caddyfile (production)
docs/                DATABASE.md, EXPORT_WORKER.md, RUN_AND_DEPLOY.md (also: server deployment), ROADMAP.md
```

## Requirements

| Use | You need |
|---|---|
| Run the API (Docker) | Docker Desktop with Compose v2, Git, and either host PHP ≥ 8.3 + Composer 2 **or** nothing else (`bootstrap-api.sh` falls back to a Composer container) |
| Run the automated test suites | Node 22, and either host PHP 8.3 with `pdo_mysql` **or** Docker (see [Testing](#testing)) |
| Run `tools/e2e.sh` | bash (Git Bash on Windows), `curl`, `node` |

Windows: use **Git Bash** for every command in this file. (PowerShell/cmd alternatives exist for the main scripts: `tools\test-all.bat`, `tools\build-schema.bat`, `tools\bootstrap-api.bat`.) XAMPP users: XAMPP's MariaDB already owns port 3306, see [Troubleshooting](#troubleshooting).

## Run it (Docker)

```bash
# 1. Install PHP dependencies into apps/api/vendor (needs internet; re-runnable, never overwrites project files)
tools/bootstrap-api.sh

# 2. Environment
[ -f .env ] || cp .env.example .env          # never overwrites an existing .env
docker compose run --rm php php artisan key:generate --show      # copy the printed key into APP_KEY= in .env
# Port 3306 busy (XAMPP, local MySQL)?  add this line to .env:   HF_DB_HOST_PORT=3307

# 3. Start the stack (mysql, redis, php-fpm, horizon queue worker, nginx)
docker compose up -d --build
docker compose ps                         # mysql must say (healthy); php, horizon, nginx, redis "Up"

# 4. Database + first account
docker compose exec php php artisan migrate
docker compose exec php php artisan hf:install you@example.com --name="Your Name" --workspace="My Workspace" --locale=ar
#   prompts for a password (min. 12 characters) and prints the WORKSPACE ID: you need it for every API call below
#   no prompt in Git Bash? prefix the command with `winpty`, or pass --password='…' (it lands in your shell history)

# 5. Check
curl -i http://localhost:8080/up          # HTTP 200
```

| Service | Where |
|---|---|
| API (nginx → php-fpm) | `http://localhost:8080` (`/up` = health check, `/api/v1/...` = API) |
| MySQL from the host | `127.0.0.1:${HF_DB_HOST_PORT:-3306}` (user `hf`, password from `.env`; root password = `DB_ROOT_PASSWORD`) |
| MySQL / Redis between containers | `mysql:3306`, `redis:6379` — keep `DB_HOST=mysql`, `DB_PORT=3306` in `.env` |

Run Laravel commands **inside the container** (`docker compose exec php php artisan …`). `apps/api/.env` is a leftover of Laravel's installer
(`DB_CONNECTION=sqlite`); the containers use the root `.env`, so `php artisan` on your host talks to a different database.

PHP code is bind-mounted but the image runs OPcache with `validate_timestamps=0`: after editing PHP files run `docker compose restart php horizon`.
After editing `docker-compose.yml` or `.env` use `docker compose up -d --force-recreate php horizon` (`restart` does not reload them).

Without Docker (PHP + MySQL/MariaDB on the host, `QUEUE_CONNECTION=sync`), and server deployment with HTTPS: **docs/RUN_AND_DEPLOY.md**.

## Environment Builder (web)

```bash
npm install                       # at the repository root (workspaces)
npm run dev:api -w apps/web       # stand-in API on :8787 (or point HF_API at your Laravel server)
npm run dev -w apps/web           # http://localhost:5173
```
Sign in with demo@holoforge.local / demo1234 to save projects on the server. See `docs/API_BUILDER.md`.
Open it, press **Load sample plan**, click a room, change a value in the right panel, switch AR/EN and dark/light. Guide: `docs/learn/02-web-shell.md`.
Fonts and the SC logo load from Google Fonts and shortcircuit.company, so the first load needs internet.

## Testing

Three layers, from fastest to most complete.

### 1. Automated suites (no Laravel needed)

```bash
tools/test-all.sh --user=hf --pass=hf        # i18n check + schema tests + type-check + PHP/MySQL suite
```

Reference result (PHP 8.3, Node 22, MariaDB 10.11; CI runs MySQL 8.4):

| Suite | Expected |
|---|---|
| `packages/i18n` parity check | `i18n OK: ar, en · 92 keys each` |
| `packages/schema` Vitest | 8 tests passed |
| `tsc --noEmit` | no output, exit 0 |
| `apps/api/tests/run.php` | `23 passed, 0 failed` (revision engine incl. 8 concurrent processes, migrator, validator, installer, partitions) |

The PHP suite drops and recreates a throwaway database `holoforge_test`, so the DB user needs rights on it. Options:

* **MySQL/MariaDB on the host:** `mysql -u root -p -e "CREATE USER 'hf'@'localhost' IDENTIFIED BY 'hf'; GRANT ALL ON \`holoforge%\`.* TO 'hf'@'localhost';"`, then the command above (add `--port=…` if not 3306; `--host=localhost` to use a socket).
* **The Docker MySQL:** its `hf` user only has rights on `holoforge`, so use root: `tools/test-all.sh --port=3307 --user=root --pass=root` (port = `HF_DB_HOST_PORT`, password = `DB_ROOT_PASSWORD`).
* **No PHP on the host:** run just the PHP suite inside the project image, on the compose network:
  `MSYS_NO_PATHCONV=1 docker compose run --rm -v "$PWD:/repo" -w /repo php php apps/api/tests/run.php --host=mysql --user=root --pass=root`
  (then `node packages/i18n/scripts/check.mjs` and `cd packages/schema && npm install && npx vitest run && npx tsc --noEmit` for the rest). This container route has not been run on Windows yet; if the volume path misbehaves, use the host-PHP route.

`--host`, `--port`, `--db`, `--user`, `--pass` are passed through to `run.php`. Windows without Git Bash: run the three suites by hand, see docs/RUN_AND_DEPLOY.md.

### 2. End-to-end API test (the running stack)

```bash
HF_EMAIL=you@example.com HF_PASSWORD='your-password' HF_WS=<workspace id> bash tools/e2e.sh
# another host/port: HF_URL=http://localhost:8080 (default)
```

49 checks over real HTTP: health, login/logout/token revocation, locale switch, import (dry-run, bad JSON, too-new schema, unknown workspace),
project list/open/ETag-304/rename/create/duplicate/delete, revisions (patch commit, **409 conflict**, **422 bad patch**, immutability of old revisions,
autosave draft → checkpoint, restore), content-addressed assets (upload, identical-bytes download, 415 for a disallowed type) and a `json_v1`
export that must go through Redis → Horizon → result download. Prints `N passed, M failed`; exit code 1 on any failure.
It creates projects named `e2e-<timestamp>` and deletes them again (deletion is soft; a background purge removes rows later).

The one check most likely to fail on a fresh setup is **"export succeeded"** — its message tells you whether the queue worker is not running or not listening on the `exports` queue.

`tools/smoke.sh '<password>'` is a shorter personal check (login + import of the v1 sample). It has the author's email and workspace id hard-coded at the top: edit `WS=` and the email before using it.

### 3. Manual calls

```bash
B=http://localhost:8080/api/v1
TOKEN=$(curl -s $B/auth/login -H 'Content-Type: application/json' -H 'Accept: application/json' \
        -d '{"email":"you@example.com","password":"YOUR_PASSWORD"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
H="Authorization: Bearer $TOKEN"; A='Accept: application/json'

curl -s -H "$A" -H "$H" -F file=@packages/schema/fixtures/v1_sample.json "$B/workspaces/WS/projects/import?dry_run=1"   # report only
curl -s -H "$A" -H "$H" -F file=@packages/schema/fixtures/v1_sample.json "$B/workspaces/WS/projects/import"             # creates a NEW project
curl -s -H "$A" -H "$H" "$B/workspaces/WS/projects"                                                                      # Projects menu
curl -s -H "$A" -H "$H" "$B/projects/PROJECT_ID"                                                                         # full scene + ETag
curl -s -H "$A" -H "$H" -H 'Content-Type: application/json' -X POST "$B/projects/PROJECT_ID/revisions" \
     -d '{"expected":1,"message":"brighter","ops":[{"op":"replace","path":"/fixtures/rows/0/8","value":9.5}]}'
curl -s -H "$A" -H "$H" -H 'Content-Type: application/json' -X POST "$B/projects/PROJECT_ID/exports" -d '{"format":"json_v1"}'
```

Always send `Accept: application/json`, otherwise Laravel answers errors with HTML. Replace `WS` with your workspace id.

### What cannot be tested yet

* `glb`, `glb_web`, `fbx`, `unity`, `hfpack` exports: the API accepts the request (202) and pushes the job to the Redis stream `hf:exports`, but the consuming workers (`workers/export`, see docs/EXPORT_WORKER.md) do not exist yet, so these jobs stay `running`. Only `json` and `json_v1` complete.
* Web client, VR menu, materials import: next phases (docs/ROADMAP.md).

## API reference (`/api/v1`, Bearer token unless noted)

Roles per workspace: `viewer < editor < admin < owner`. Non-members get **404** (never 403) so ids cannot be probed.

| Method & path | Purpose | Role |
|---|---|---|
| `POST auth/login` *(public, 10/min)* | `{email, password, device?}` → `{token, user}` | — |
| `GET me` · `PATCH me` · `POST auth/logout` | profile; `PATCH` takes `locale` (`ar`\|`en`), `digits` (`latn`\|`arab`), `name` | any |
| `GET workspaces/{ws}/projects` | Projects menu, keyset pagination (`limit` ≤ 100, `cursor`) | viewer |
| `POST workspaces/{ws}/projects` | `{name, module?, template?}` → blank or from template | editor |
| `POST workspaces/{ws}/projects/import` | multipart `file` (or raw JSON body), optional `name`; `?dry_run=1` = report only; accepts Aura v1 and v2; always creates a **new** project | editor |
| `POST workspaces/{ws}/assets` | multipart `file`, `kind` (`texture`,`hdri`,`model`,`ies`,`lightmap`,`thumbnail`,`font`,`other`), `name?` — stored by SHA-256 | editor |
| `GET projects/{p}` | metadata + full head scene; `ETag` = revision, `If-None-Match` → 304 | viewer |
| `PATCH projects/{p}` · `POST projects/{p}/duplicate` | rename/describe · copy (assets shared by hash) | editor |
| `DELETE projects/{p}` | soft delete | admin |
| `GET projects/{p}/revisions` · `GET …/revisions/{n}` | history (newest first) · one revision | viewer |
| `POST projects/{p}/revisions` | `{expected, message?, milestone?, ops[]}` (JSON Patch) or `{expected, scene}`; stale `expected` → **409 `revision_conflict`** | editor |
| `POST projects/{p}/revisions/{n}/restore` | new revision containing an old document (history is never rewritten) | editor |
| `PUT projects/{p}/draft` · `POST …/draft/checkpoint` | cheap autosave `{base, ops}` · turn the draft into a revision | editor |
| `POST projects/{p}/exports` · `GET …/exports/{id}` | `{format, revision?, options?}` → 202; poll until `succeeded`, then GET `download` | viewer |
| `GET assets/{sha256}` | download an asset the user's workspace owns | member |

Export formats: `json`, `json_v1` (legacy Aura file), `hfpack`, `glb`, `glb_web`, `fbx`, `unity` (the last five need the Phase 6 workers). Results expire after 14 days.
Rate limits: login 10/min, import 20/min, exports 30/min, assets 60/min, everything else 240/min (HTTP 429).
Errors are JSON with a `message`; domain errors (conflict, bad patch, bad import, unsupported type, …) also carry a stable `code`. Import validation failures return `422 invalid_document` with an `errors` list.

## Configuration

Root `.env` (read by the containers). Most keys come from `.env.example`.

| Key | Meaning |
|---|---|
| `APP_KEY` | **Required.** `docker compose run --rm php php artisan key:generate --show` |
| `DB_HOST` `DB_PORT` `DB_DATABASE` `DB_USERNAME` `DB_PASSWORD` `DB_ROOT_PASSWORD` | Database; inside Docker keep host `mysql`, port `3306`. Optional `DB_READ_HOST` for a read replica |
| `HF_DB_HOST_PORT` | Host-side MySQL port in `docker-compose.yml` (default 3306) |
| `CACHE_STORE` `QUEUE_CONNECTION` `SESSION_DRIVER` `REDIS_HOST` | `redis` in Docker (needed for exports) |
| `HF_SCHEMA_PATH` | JSON Schema used by import validation. `docker-compose.yml` sets it to the mounted `/packages/schema/schema/project.v2.schema.json` |
| `HF_ASSET_DISK` | `local` (default) or `s3` |
| `HF_MAX_IMPORT_BYTES` · `HF_MAX_ASSET_BYTES` | 25 MB import limit · 200 MB asset limit |

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Import fails: `file_get_contents(/var/www/html/../../packages/schema/…project.v2.schema.json) … No such file` | The container only mounts `apps/api`; the schema lives in `packages/`. Use the shipped `docker-compose.yml` (mounts it read-only and sets `HF_SCHEMA_PATH`), then `docker compose up -d --force-recreate php horizon`. Check: `docker compose exec php printenv HF_SCHEMA_PATH` |
| `ports are not available: … 127.0.0.1:3306 … forbidden by its access permissions` | Something else owns 3306 (on Windows usually XAMPP's MariaDB). Put `HF_DB_HOST_PORT=3307` in `.env`, run `docker compose up -d`. If that fails too, check `netsh interface ipv4 show excludedportrange protocol=tcp` and pick a port outside those ranges |
| `service "php" is not running` / login failed | The stack did not start (see the line above it, usually mysql). `docker compose ps`, `docker compose logs mysql php` |
| `ls: C:/Program Files/Git/…` for a path starting with `/` | Git Bash rewrites Unix-style paths. Prefix with `MSYS_NO_PATHCONV=1` |
| Edited PHP, nothing changed | OPcache does not check timestamps: `docker compose restart php horizon` |
| Edited `.env` / compose file, nothing changed | `restart` keeps the old container config: `docker compose up -d --force-recreate php horizon` |
| `No application encryption key has been specified` | Empty `APP_KEY=` in the root `.env` overrides `apps/api/.env`. Set it in the root `.env` and recreate the containers |
| `php artisan …` on the host fails or uses SQLite | The host reads `apps/api/.env` (SQLite). Use `docker compose exec php php artisan …` |
| Export stays `queued` | Horizon is not consuming the `exports` queue or is not running. `config/horizon.php` must list `'queue' => ['default', 'exports']`; check `docker compose logs horizon` and `docker compose exec php php artisan horizon:status` |
| Export stays `running` | Format needs a Phase 6 worker (anything except `json`/`json_v1`); expected for now |
| `429 Too Many Attempts` on login | 10 logins per minute per client; wait a minute |
| `hf:install`: password rejected | Minimum 12 characters |
| Tests: `Access denied … CREATE DATABASE holoforge_test` | The DB user needs rights on `holoforge_test`; see [Testing](#1-automated-suites-no-laravel-needed) |

## Housekeeping

* `gitignore` (no leading dot) in the repo root is the complete ignore file; the real `.gitignore` is a shorter one. Rename it over `.gitignore` before committing.
* Never commit `.env`, `apps/api/.env`, `apps/api/database/database.sqlite`, or `storage/logs/*`.
* Horizon dashboard: the gate in `app/Providers/HorizonServiceProvider.php` allows nobody, so `/horizon` is only reachable with `APP_ENV=local`. Add emails there before relying on it elsewhere.
* Backups, monthly partition maintenance, production Compose overlay (Caddy, HTTPS): docs/RUN_AND_DEPLOY.md, section 5.

## Status

| Piece | State |
|---|---|
| MySQL schema (22 tables, partitioned audit log) | Applied and benchmarked (docs/DATABASE.md) |
| Revision engine (snapshots + patches + head + coalesced drafts + restore) | 23 PHP tests on a real database, incl. 8-process concurrency |
| v1 → v2 migration + v2 → v1 legacy export | Tested; PHP and TypeScript agree on a shared golden file |
| JSON Schema v2 + validator, AR/EN catalogs | Tested (TypeScript, PHP semantic layer) |
| Laravel controllers, routes, jobs, Docker | Running; covered end-to-end by `tools/e2e.sh` |
| Production overlay (Caddy/HTTPS) | Written, not yet run — review before first use |
| Web client, VR menu, materials/ambientCG import, GLB/FBX/Unity workers | Next phases |
