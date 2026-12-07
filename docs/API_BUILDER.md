# Environment Builder API (v1)

Base: `/api/v1`. All routes need `Authorization: Bearer <token>` (Sanctum personal access token from `POST /auth/login`). JSON in, JSON out. Times are ISO 8601 UTC. Errors are `{ "code": "...", "message": "..." }` plus extra fields.

Implemented twice, with the same behaviour: Laravel (`apps/api`) and a development stand-in (`apps/web/dev-server/server.mjs`). `apps/web/src/server/contract.test.ts` is the contract as tests and runs against either.

## Sign in
| Request | Result |
|---|---|
| `POST /auth/login` `{ email, password, device }` | `{ token, user }`. Wrong credentials: `422 bad_credentials`-style validation error |
| `POST /auth/logout` | revokes the token |
| `GET /me` | the user |
| `GET /workspaces` | `{ data: [{ id, name, slug, role }] }`: the workspaces you belong to (`role`: viewer, editor, admin, owner) |

## Builder projects
Roles: viewer reads; editor creates, saves, renames, duplicates and makes checkpoints; admin deletes. Not a member of the workspace: `404` (existence is not revealed).

| Request | Result |
|---|---|
| `GET /workspaces/{ws}/builder-projects?limit=24&cursor=` | `{ data: [{ id, name, revision, rooms, area, levels, updated_at, created_at, thumbnail }], next_cursor }`, newest first, keyset paging. `thumbnail` is a PNG data URL or null |
| `POST /workspaces/{ws}/builder-projects` `{ name, plan?, thumbnail? }` | `201 { id, revision: 1 }`. No `plan` = an empty environment |
| `GET /builder-projects/{id}` | `{ id, name, revision, role, updated_at, plan }` with `ETag: "b<revision>"`; `If-None-Match` gives `304` |
| `PUT /builder-projects/{id}` `{ base, plan, name?, thumbnail? }` | `{ revision, updated_at }`. **`base` is the revision you started from.** If it is not the newest: `409 { code: "stale", revision, name, updated_at }` and nothing changes. Saving the same plan and name again returns the same revision (no new one) |
| `PATCH /builder-projects/{id}` `{ name }` | rename (no new revision) |
| `POST /builder-projects/{id}/duplicate` `{ name? }` | `201 { id, revision: 1 }`: an independent copy (no history) |
| `DELETE /builder-projects/{id}` | `204`; soft delete; admin only |
| `GET /builder-projects/{id}/revisions` | `{ data: [{ number, kind: auto/manual/restore, label, size, created_at }] }`, newest first |
| `POST /builder-projects/{id}/revisions` `{ label? }` | `201 { number }`: a named checkpoint of the current head |
| `GET /builder-projects/{id}/revisions/{n}` | `{ number, plan }` |
| `POST /builder-projects/{id}/revisions/{n}/restore` | `{ revision }`: the old plan becomes the new head (new revision number; the old head stays in history) |

### Error codes
`stale` (409), `invalid_plan` (422, the message says what is wrong), `invalid_base` (422), `invalid_name` (422), `invalid_thumbnail` (422, must be a PNG data URL of at most 64 KB), `plan_too_large` (413, over 8 MB), `not_found` (404), `bad_request` (400), and the usual `401` and `403`.

### What the server checks in a plan (`PlanGuard`)
Schema `holoforge.environment/1`, units `m`, wall thickness 0.01 to 2 m, `vertices` an object of `[x, z]` pairs, 1 to 64 levels, rooms with at least 3 vertices that exist, unique ids, openings that point to existing rooms, sane counts. Geometry itself is checked by the TypeScript kernel in the browser; the server only keeps a broken client from storing a broken document.

### History
One automatic checkpoint at most every 10 minutes of editing (`HF_BUILDER_CHECKPOINT_SECONDS`), the newest 50 automatic ones kept (`HF_BUILDER_KEEP_AUTO`); manual and restore entries are never pruned.

## Setup on your machine (Laravel side)
1. Copy the files from the zip over `apps/api`. New: `database/sql/005_builder.sql`, `database/migrations/2026_11_08_000005_create_builder_tables.php`, `app/Services/Builder/*`, `app/Http/Controllers/Api/V1/{BuilderProjectController,WorkspaceController}.php`, `config/cors.php`, `tests/run_builder.php`. Changed: `routes/api.php`, `app/Support/Access.php`, `app/Providers/HoloforgeServiceProvider.php`, `config/holoforge.php`.
2. `php artisan migrate`.
3. If the web app is served from another origin than the API, set `HF_CORS_ORIGINS=https://your-web-origin` (comma separated; the default allows `localhost:5173`).
4. Storage tests (needs MySQL; **it drops and recreates the database named by `--db`**):
   `php apps/api/tests/run_builder.php --host=127.0.0.1 --db=holoforge_builder_test --user=hf --pass=hf`
5. The web contract against the real API:
   `HF_CONTRACT_URL=http://localhost:8000/api/v1 HF_EMAIL=you@example.com HF_PASSWORD=... npm run test:contract -w apps/web`
   (add `HF_VIEWER_EMAIL/PASSWORD` and `HF_OUTSIDER_EMAIL/PASSWORD` to also run the role tests).
6. Run the web app against it: `HF_API=http://localhost:8000 npm run dev -w apps/web`, open http://localhost:5173 and use **Sign in**. Without PHP, `npm run dev:api -w apps/web` starts the stand-in on port 8787 (demo@holoforge.local / demo1234; viewer@holoforge.local / viewer1234), which is what the web app uses by default.

I could not run PHP or MySQL where I built this. The PHP follows the same contract, and the TypeScript side of the contract is tested. If a PHP test fails, the first places to look are `tests/run_builder.php` (a helper name that differs in your tree), `SceneCodec::decode` (it must return objects, not arrays), and MySQL strict mode on the `DECIMAL`/`BLOB` columns.


## Addendum: native PHP implementation (Step 9b)
`apps/api-php` implements this contract without Laravel. Differences and additions:
- `POST /auth/login` takes an optional `mode`: `"session"` (default: HttpOnly cookie `hf_sid`, the answer is `{user, csrf}`) or `"token"` (the answer is `{token, user}`). Cookie sessions must send `X-CSRF-Token` on POST/PUT/PATCH/DELETE (403 `csrf` otherwise). Bearer tokens need no CSRF header.
- Extra errors: `429 too_many_attempts` (with `Retry-After`), `403 csrf`, `415 unsupported_media_type`, `400 bad_request`.
- `GET /capabilities` (no sign-in): `{api, version, auth, features, heavyUrl}`; lets the app know which optional servers exist.
- `GET /workspaces` returns one private workspace per person (`role: "owner"`); its id is opaque and per person.
