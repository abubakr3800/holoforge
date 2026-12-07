# Learn 09: Server save, login and conflicts

## The idea in one paragraph
A project can live in this browser (as before) or on the server in a workspace. The editor does not care which: it talks to a `Library`, and the library talks to a `Backend`. `IndexedDbBackend` stores in the browser; `ServerBackend` calls the API. The server adds one thing the browser store does not need: **a revision number**, so that two people (or two browsers) cannot silently overwrite each other.

## Revision check (compare and set)
Every project has a `revision`. Opening a project tells the editor its revision. Every save says "I started from revision N". The server saves only if N is still the newest (inside one transaction, with the row locked); then the revision becomes N+1. If someone saved in between, the server answers `409 stale` with the newest revision and changes nothing. The editor then shows a dialog with three choices: **save mine as a new project** (safe, highlighted), **keep mine** (replace theirs: the next save is based on their revision), or **take theirs** (reload theirs, drop my unsaved changes).
- Same plan saved twice: no new revision (hash compare), so retries and idle autosaves cost nothing.
- Rename from the projects page does not change the revision.

## Files
| File | Job |
|---|---|
| `server/api.ts` | `ApiClient`: bearer token, JSON, errors become `ApiError(status, code, message, body)` |
| `server/session.ts` | login, logout, the saved session (token, user, workspace) |
| `server/serverBackend.ts` | `Backend` over the API; maps 409 to `StaleError` |
| `projects/autosave.ts` | now tracks the base revision and reports `conflict` |
| `projects/library.ts` | optional backend methods (`create`, `save`, `rename`, `duplicate`) for backends that own ids and revisions |
| `ui/loginDialog.ts`, `ui/modal.ts` | sign-in dialog (and workspace choice), choice dialog |
| `views/landing/landing.ts` | tabs **This browser / Server**, account chip, **Copy to server / Copy to this browser** |
| `dev-server/server.mjs` | the stand-in API (same contract) for development and tests |
| `server/contract.test.ts` | the contract as tests; runs against the stand-in or the real API |

## PHP side (apps/api)
`BuilderService` (save, history, list), `PlanGuard` (shape checks), `BuilderProjectController`, `WorkspaceController`, tables `builder_projects` and `builder_revisions` (`database/sql/005_builder.sql`). The list reads summary columns and never decodes plans. Plans are canonical JSON, gzip above 512 bytes (same `SceneCodec` as scenes). Setup and the test commands are in `docs/API_BUILDER.md`.

## Try it
1. `npm run dev:api -w apps/web` in one terminal, `npm run dev -w apps/web` in another.
2. **Sign in** (demo@holoforge.local / demo1234). Create a project on the Server tab and draw a room: the chip says Saved.
3. Open the same address in a private window, sign in, open the project, place a room there. Go back to the first window and place a room: the conflict dialog appears.
4. Card menu > Copy to server / Copy to this browser. Sign out.
