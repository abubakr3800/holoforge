# Learn 10: The native PHP API and the one-list projects page

## The idea in one paragraph
The web app and the API live on the same site, so the app finds the API by itself (`api/v1` next to the page) and there is nothing to type. Sign-in gives the browser a **session cookie** it cannot read (HttpOnly) plus a **CSRF token** the app sends with every change. The projects page shows two sections: **Saved** (on the server) and **Pending save** (only in this browser). If the server is missing, everything still works and everything is pending.

## One request, step by step (`PUT /api/v1/builder-projects/{id}`)
1. Apache's `.htaccess` sends the URL to `index.php` (any URL that is not a real file).
2. `index.php` loads the config, builds a `Request`, and hands it to `App::run()`. Any `ApiError` becomes a clean JSON answer; any other error becomes a generic 500 with an id, details go to the server log only.
3. `App` asks `Auth` who is calling (cookie session or bearer token), and for a cookie session checks the CSRF header.
4. `Store::find($publicId, $userId)` finds the project only if this person owns it. Someone else's project and a missing one give the same 404.
5. The body is validated (base revision, plan shape through `PlanGuard`, name, thumbnail), then `Store::save` runs one transaction: lock the row, compare the base with the head revision (409 `stale` if different), skip if the plan hash is unchanged, otherwise write the new revision and maybe a history checkpoint.

## Files (`apps/api-php/`)
| File | Job |
| --- | --- |
| `index.php` | the only public entry; error to JSON |
| `.htaccess` | rewrite to `index.php`; keep the `Authorization` header; deny direct access to everything else |
| `src/bootstrap.php` | strict settings, class loader, `hf_config()` |
| `src/Request.php` | method, path after `/api/v1`, JSON body (size and type checked), visitor address |
| `src/Response.php` | one place that writes answers and the safety headers |
| `src/App.php` | the routes and handlers |
| `src/Auth.php` | sign-in, sessions, CSRF, bearer tokens, cool-down, audit log |
| `src/Store.php` | projects and history on MySQL (compare-and-set saves, keyset paging) |
| `src/PlanGuard.php` | shape and size checks of a plan before it is stored |
| `src/Codec.php`, `src/Ulid.php`, `src/Db.php`, `src/ApiError.php` | canonical JSON + gzip, public ids, prepared-statement PDO, refusals |
| `bin/create-user.php` | creates a person (command line only) |
| `sql/hf_native_schema.sql` | the six `hf_` tables |
| `tests/http.test.mjs` | browser-style security tests |

## Why it is built this way
- **Cookie + CSRF for the browser, token for programs**: a script injected into the page cannot read an HttpOnly cookie, and a foreign site cannot set the CSRF header. Tokens are stored only as hashes.
- **Opaque ids**: the browser sees ULIDs and HMAC-made workspace and user ids, never database numbers.
- **Compare-and-set saves**: two browsers cannot overwrite each other silently; the loser gets a dialog.
- **Plan passed through as text** on read: no decode and re-encode of a large document.
- **Keyset paging** (`updated_at, id`): page 500 costs the same as page 1.
- **Sign-in cool-down**: 5 failures per email+address or 20 per address in 15 minutes give 429; unknown email and wrong password take the same time and give the same answer.

## The web side
| File | Change |
| --- | --- |
| `server/session.ts` | `defaultApiUrl()` finds the API from the page address; the session keeps a CSRF token (cookie mode) or a token (stand-in/programs) |
| `server/api.ts` | sends cookies to the same site and the CSRF header on changes |
| `ui/loginDialog.ts` | email and password only |
| `views/landing/landing.ts` | Saved and Pending sections, `saveToServer` (server first, then remove the local copy), `saveAll`, graceful fallback when the server is down |
| `projects/library.ts` | `arrange()`: the filter and sort shared by both lists |
