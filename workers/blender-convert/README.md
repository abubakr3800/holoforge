# GLB → FBX converter (Blender)

Same idea as `workers/dwg-convert`: a small service on Railway does the heavy job, the key stays on the server.

| Piece | Where it runs | Used for |
|---|---|---|
| `Dockerfile` + `app.py` + `convert_endpoint.py` | its own Railway service | `POST /api/convert/glb-to-fbx` |
| `blender_glb_to_fbx.py` | inside that service (and on your PC when Blender is installed) | the Blender script: import GLB, export FBX, re-import and compare |
| `apps/web/fbx-plugin.ts` | `npm run dev` | `/__fbx`: uses the service when `BLENDER_API_URL` is set, else your local Blender |

## 1. Railway (a separate service, not the ODA one: Blender is big and needs its own memory)
1. New service from the GitHub repo. In Settings set **Root Directory** to `workers/blender-convert`; Railway builds the `Dockerfile` there.
2. Variables: `CONVERT_API_KEY` = a long random string (`openssl rand -hex 32`). Optional: `CONVERT_MAX_MB` (100), `CONVERT_TIMEOUT` (180).
3. The build downloads Blender 4.5 LTS and runs it once (`bpy.app.version_string`), so a missing system library fails the build, not a customer. If the download says 404, put the newest 4.5.x from https://www.blender.org/download/lts/4-5/ in `BLENDER_VERSION`.
4. Check:
   `curl https://YOUR-SERVICE/health` → `{"blender":true,"configured":true,...}`
   `curl -s -X POST -H "Authorization: Bearer $KEY" --data-binary @model.glb "https://YOUR-SERVICE/api/convert/glb-to-fbx" -o model.fbx -D -`
   Without the key the route answers 503; a wrong key is 401; a second file while one is converting is 503 "busy"; a round trip that does not match is 422 with the report.

## 2. Your PC (`npm run dev`)
In `apps/web/.env`: `BLENDER_API_URL=https://YOUR-SERVICE` and `BLENDER_API_KEY=...`. Leave both out to use Blender installed on the PC (`BLENDER_PATH` if it is not found).

Tests: `python -m pytest workers/blender-convert` (a fake blender stands in).
