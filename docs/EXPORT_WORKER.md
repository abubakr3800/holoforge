# Export worker contract (Phase 6)

`ExportController` inserts an `export_jobs` row (deduped by `revision_id + format + options_hash`) and dispatches `RunExportJob`.
PHP produces `json` and `json_v1`. Every other format is published to the Redis stream `hf:exports` with fields `job` (export_jobs.id) and `format`.

Worker loop (Node 22 container; Blender 4.x container for `fbx`):

1. `XREADGROUP` from `hf:exports` (group `workers`), claim the job; skip if `export_jobs.status <> 'running'`.
2. Load the revision document (`GET /projects/{id}/revisions/{n}` with a service token) and the environment version assets by sha256.
3. Build by format:
   - `glb`: `@gltf-transform/core` assembles environment GLB + one shared mesh per fixture type, one node per fixture row, `KHR_lights_punctual` spot lights (candela; inner cone = angle × (1 − penumbra)), `extras.holoforge` metadata; validate with `gltf-validator`.
   - `glb_web`: same, then `gltfpack`/meshopt + KTX2 (`toktx`).
   - `fbx`: editor GLB → Blender headless export script (versioned), round-trip check (bounds, fixture count).
   - `hfpack`: zip of manifest, scene JSON, environment GLB, textures, IES files, with sha256 manifest.
   - `unity`: hfpack + importer metadata for `com.sc.holoforge-importer`.
4. Store the result as a content-addressed asset (same insert as `AssetController`), then `UPDATE export_jobs SET status='succeeded', result_asset_id=?, finished_at=NOW(3)`. On error set `status='failed'` with a short `error`.
5. Results expire at `expires_at`; identical future requests reuse the finished job.

## FBX in development (before the worker exists)

`npm run dev` serves `POST /__fbx` (apps/web/fbx-plugin.ts): the web app sends the physical-light GLB and the dev server returns the FBX, made either by the
Railway service `workers/blender-convert` (`BLENDER_API_URL` + `BLENDER_API_KEY` in `apps/web/.env`) or by Blender on the PC (`BLENDER_PATH`). `HF_FBX_LIGHTS=keep` also writes the lights.
`workers/blender-convert/blender_glb_to_fbx.py` re-imports its own FBX and fails (exit 3) when the fixture count or the model size changed; the worker will reuse the same script.
