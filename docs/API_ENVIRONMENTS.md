# Server contract for environments (not built yet)

Today the API stores `holoforge.project/2` lighting scenes. The Environment Builder document is different (`holoforge.environment/1`) and is meant to be referenced by projects through `projects.environment_version_id`. To save environments on the server, add the endpoints below next to the existing ones in `apps/api/routes/api.php` (same `auth:sanctum` group, same workspace access checks as `ProjectController`).

| Method and path | Body / result |
|---|---|
| `GET workspaces/{ws}/environments?cursor=&limit=` | `{ data: [{ id, name, rooms, area, levels, updated_at, created_at, thumbnail }], next_cursor }`: keyset on `(updated_at, id)` like the projects menu |
| `POST workspaces/{ws}/environments` | `{ name, plan? }` creates; returns `{ id, revision }` |
| `GET environments/{id}` | `{ id, name, revision, plan }` with `ETag: "r<revision>"` |
| `PUT environments/{id}` | `{ base, name?, plan }`: saves; `409 { code: "stale", revision }` if `base` is older than the server revision (the web app then offers *keep mine* / *take theirs*) |
| `PATCH environments/{id}` | `{ name }` |
| `POST environments/{id}/duplicate`, `DELETE environments/{id}` | as for projects (soft delete) |
| `GET environments/{id}/revisions`, `POST .../restore` | checkpoints (the editor already has undo patches to build these) |

Notes for the implementation: validate `plan.schema === "holoforge.environment/1"` and a size cap (images are embedded as small JPEG data URLs, about 50 KB each); store the JSON compressed like `SceneCodec` does; keep `rooms`, `area`, `levels` as columns so the list never decodes plans; thumbnails go through the existing asset store (`assets/{sha}`).

The web app side is one class: `ServerBackend implements Backend` (see `projects/library.ts`).
