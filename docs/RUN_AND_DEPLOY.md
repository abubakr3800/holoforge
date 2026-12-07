# Run Holoforge locally, import the database, deploy to a server

> Verified in the build sandbox: the SQL schema import, `tools/db/apply.php`, the PHP/TypeScript/i18n test suites.
> **Not executed there** (no Composer package access, no Docker): `tools/bootstrap-api.sh`, `php artisan …`, Docker/Caddy. Those steps are the
> standard Laravel/Docker flow; if one fails on your machine, send me the exact error and I will fix the project.

## 0. What you need

| | Local PC | Server |
|---|---|---|
| OS | Windows (use **Laragon** + Git Bash), macOS, or Linux | Ubuntu 24.04 VPS, ≥ 2 vCPU / 4 GB RAM / 40 GB disk |
| Software | PHP 8.2+ (8.3 recommended; `pdo_mysql, mbstring, zip, intl`), Composer 2, Node 22, **MySQL 8.0/8.4 or MariaDB 10.5+**, Git. Or Docker Desktop instead of the first four | Docker Engine + Compose plugin, Git |
| Also | | A domain name (DNS A record to the server IP) |

Laragon (Windows) installs PHP, MySQL, Composer and Node in one click and gives you "Terminal" with Git Bash: use that terminal for every command below.

### Using XAMPP (MariaDB) on Windows

XAMPP ships **MariaDB**, not MySQL. The project supports both (the schema and all 23 PHP tests pass on MySQL 8.0 and on MariaDB 10.11; the very old MariaDB 10.4 inside some XAMPP builds is untested, so send me the exact error if one appears). Differences you will notice:
* The tools pick the collation automatically: `utf8mb4_0900_ai_ci` on MySQL 8, `utf8mb4_unicode_ci` on MariaDB. When you create the database yourself in phpMyAdmin on MariaDB, choose `utf8mb4_unicode_ci`.
* XAMPP's `root` user has an **empty password** and no `hf` user exists, so use root: `php tools/db/apply.php --fresh --user=root` (add `--port=3307` or similar if your XAMPP MySQL is not on 3306; check the XAMPP control panel).
* PowerShell has no `tools/test-all.sh`. Run the three suites one by one:
  `node packages/i18n/scripts/check.mjs`, then `cd packages/schema; npm install; npx vitest run; cd ../..`, then `php apps/api/tests/run.php --user=root`.
  (Or open **Git Bash** and use `tools/test-all.sh --user=root`.)
* Check `php -v`: Laravel needs PHP 8.2 or newer. XAMPP builds with an older PHP need an update before step 3.

## 1. Local, path A: database + business logic only (5 minutes, no Laravel)

1. Create a MySQL user (as root): `mysql -u root -p -e "CREATE USER 'hf'@'localhost' IDENTIFIED BY 'hf'; GRANT ALL ON \`holoforge%\`.* TO 'hf'@'localhost';"`
2. Unzip `holoforge.zip`, open a terminal in `holoforge/`.
3. Create the database: `php tools/db/apply.php --fresh --user=hf --pass=hf` → prints `001…004 statements OK` (22 tables in database `holoforge`).
4. Install test deps once: `cd packages/schema && npm install && cd ../..`
5. Run everything: `tools/test-all.sh --user=hf --pass=hf` → expect i18n OK, 8 TypeScript tests, **23 PHP tests passed** (they create/drop the throwaway database `holoforge_test`).
6. Optional load test: `mysql -u hf -phf < tools/db/seed.sql` (≈ 35 s, ≈ 1.4 GB: 20k projects, 600k revisions) then `mysql -u hf -phf < tools/db/bench.sql` to see the query plans and timings.

## 2. Importing the database (pick one)

* **A. One file (phpMyAdmin, hosting panel, CLI):** `tools/build-schema.sh` writes `database/holoforge_schema.sql` (already in the zip).
  Create an empty database (`utf8mb4_0900_ai_ci` on MySQL 8, `utf8mb4_unicode_ci` on MariaDB), then `mysql -u hf -p holoforge < database/holoforge_schema.sql`, or phpMyAdmin → database → *Import* → choose the file.
  Result: 22 empty tables + the `lighting` module row.
* **B. Laravel migrations:** `php artisan migrate` (section 3). Same tables; also records them in Laravel's `migrations` table. **Use A or B on a database, never both.**
* **C. Restoring real data from a dump:** `gunzip -c db.sql.gz | mysql -u hf -p holoforge` (the dump from `tools/backup.sh`). Assets are files, not rows: restore `assets.tgz` into `apps/api/storage/app` as well, or images/GLBs will 404.

## 3. Local, path B: the full API

1. `tools/bootstrap-api.sh` (needs internet). It creates a fresh Laravel app, copies it around the Holoforge files **without overwriting them**, installs Sanctum, Horizon and the JSON-schema validator, and registers the service provider.
2. Edit `apps/api/.env` (no Redis needed locally):
   ```
   DB_CONNECTION=mysql  DB_HOST=127.0.0.1  DB_PORT=3306  DB_DATABASE=holoforge  DB_USERNAME=hf  DB_PASSWORD=hf
   CACHE_STORE=file  QUEUE_CONNECTION=sync  SESSION_DRIVER=file
   ```
3. `cd apps/api && php artisan migrate` (skip if you imported the SQL file in section 2A).
4. Create your account and workspace: `php artisan hf:install you@example.com --name="Abubakr" --workspace="SC R&D" --locale=ar` → copy the printed **workspace id**.
5. `php artisan serve` → `curl http://127.0.0.1:8000/up` should answer 200.
6. Smoke test (replace `WS`; the sample file is `packages/schema/fixtures/v1_sample.json`, or use the JSON your old Aura tool exported):
   ```bash
   B=http://127.0.0.1:8000/api/v1
   TOKEN=$(curl -s $B/auth/login -H 'Content-Type: application/json' -d '{"email":"you@example.com","password":"YOUR_PASSWORD"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
   H="Authorization: Bearer $TOKEN"
   curl -s -H "$H" -F file=@packages/schema/fixtures/v1_sample.json "$B/workspaces/WS/projects/import?dry_run=1"    # report only
   curl -s -H "$H" -F file=@packages/schema/fixtures/v1_sample.json "$B/workspaces/WS/projects/import"              # creates a NEW project
   curl -s -H "$H" "$B/workspaces/WS/projects"                                                                       # the Projects menu
   curl -s -H "$H" "$B/projects/PROJECT_ID"                                                                          # open it: full scene, revision, ETag
   curl -s -X POST -H "$H" -H 'Content-Type: application/json' "$B/projects/PROJECT_ID/revisions" \
        -d '{"expected":1,"message":"brighter","ops":[{"op":"replace","path":"/fixtures/rows/0/8","value":9.5}]}'
   curl -s -H "$H" "$B/projects/PROJECT_ID/revisions"                                                                # history
   curl -s -X POST -H "$H" -H 'Content-Type: application/json' "$B/projects/PROJECT_ID/exports" -d '{"format":"json_v1"}'   # legacy file back
   ```
   Locally only request `json` and `json_v1` exports; GLB/FBX/Unity need the Phase 6 workers and Redis.
7. Change the AR/EN preference: `curl -X PATCH -H "$H" -H 'Content-Type: application/json' $B/me -d '{"locale":"ar"}'`.

There is no web screen yet: today you drive the API with curl/Postman. The web client is the next phase.

## 4. Local, path C: Docker

`tools/bootstrap-api.sh` once (step 3.1), `cp .env.example .env`, put an `APP_KEY` in it (`docker compose run --rm php php artisan key:generate --show`),
then `docker compose up -d --build`, `docker compose exec php php artisan migrate`, `docker compose exec php php artisan hf:install …`. API at `http://localhost:8080`.

## 5. Deploy to an online server (Ubuntu 24.04 VPS + Docker + automatic HTTPS)

Why a VPS: the PHP API and MySQL alone would run on cPanel hosting (PHP 8.3 + SSH + Composer), but the planned GLB/FBX workers (Node, Blender), Redis queues and Horizon need a server you control.

1. **Prepare the server**: `adduser deploy && usermod -aG sudo deploy`, add your SSH key, disable password login in `/etc/ssh/sshd_config` (`PasswordAuthentication no`), `ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable`, `apt update && apt upgrade -y`.
2. **Install Docker**: `curl -fsSL https://get.docker.com | sh && usermod -aG docker deploy` (log in again).
3. **DNS**: create an A record `holoforge.yourdomain.com → server IP`; edit `infra/Caddyfile` to your domain.
4. **Put the code on the server**: on your PC run `tools/bootstrap-api.sh` once, then commit the whole repo (`vendor/` and `.env` are git-ignored) to a **private** Git repository; on the server `git clone … /srv/holoforge`.
5. **Configure** `/srv/holoforge/.env`: `cp .env.example .env`, then set `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL=https://holoforge.yourdomain.com`, strong values from `openssl rand -base64 24` for `DB_PASSWORD` and `DB_ROOT_PASSWORD`, and `APP_KEY` from `docker compose run --rm php php artisan key:generate --show`.
6. **Start**: `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build`.
7. **Install PHP dependencies and the database**:
   ```
   docker compose exec php composer install --no-dev --optimize-autoloader
   docker compose exec php php artisan migrate --force
   docker compose exec php php artisan hf:install you@example.com --name="Abubakr" --workspace="SC R&D" --locale=ar
   docker compose exec php php artisan config:cache && docker compose exec php php artisan route:cache
   ```
8. **Scheduler** (monthly audit-partition maintenance): `crontab -e` → `* * * * * cd /srv/holoforge && docker compose exec -T php php artisan schedule:run >/dev/null 2>&1`
9. **Backups**: `crontab -e` → `0 2 * * * /srv/holoforge/tools/backup.sh`. Copy `backups/` off the server (rclone/S3). Once a month restore the newest dump into a scratch database to prove it works.
10. **Move your local data to the server (optional)**: `mysqldump -u hf -p --single-transaction --hex-blob holoforge | gzip > local.sql.gz`, `scp` it up, drop and recreate the server database, then `gunzip -c local.sql.gz | docker compose exec -T mysql mysql -uroot -p"$DB_ROOT_PASSWORD" holoforge`. Copy `apps/api/storage/app/cas` too (assets are referenced by sha256).
11. **Verify**: `curl https://holoforge.yourdomain.com/up`, then repeat the smoke test from 3.6 with `B=https://holoforge.yourdomain.com/api/v1`. Logs: `docker compose logs -f php nginx caddy`.
12. **Update later**: `git pull && docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build && docker compose exec php composer install --no-dev -o && docker compose exec php php artisan migrate --force && docker compose exec php php artisan config:cache && docker compose exec php php artisan horizon:terminate`.

Security checklist: MySQL and Redis are not published; `APP_DEBUG=false`; HTTPS only (Caddy); strong passwords; firewall on; backups off-server and restore-tested; update images monthly (`docker compose pull`).
Growth hooks (no code change): managed MySQL → change `DB_HOST`; read replica → `DB_READ_HOST`; S3-compatible storage for assets → `HF_ASSET_DISK=s3`.
