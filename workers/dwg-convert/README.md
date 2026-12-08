# DWG → DXF converter

Three pieces, one job: turn a `.dwg` into a real `.dxf` with the ODA File Converter, so the importer gets exact arcs, closed polylines and mirrored blocks.

| Piece | Where it runs | Used for |
|---|---|---|
| `convert_endpoint.py` | your Railway Flask service (the one that already has ODA) | `POST /api/convert/dwg-to-dxf` |
| `apps/api-php`  `POST /api/v1/convert/dwg` | Namecheap / XAMPP | the live site: signed-in user → API → Railway (key stays on the server) |
| `tools/dwg-to-dxf.mjs` | your PC | converting files by hand, or in a script |

## 1. Railway
1. Copy `convert_endpoint.py` next to `app.py`. In `app.py` add `from convert_endpoint import bp as convert_bp` and `app.register_blueprint(convert_bp)`.
2. Variables: `CONVERT_API_KEY` = a long random string (`openssl rand -hex 32`). Optional: `ODA_BIN`, `ODA_USE_XVFB` (default 1), `CONVERT_MAX_MB` (30), `CONVERT_TIMEOUT` (120).
3. Deploy, then check: `curl -s -X POST -H "Authorization: Bearer $KEY" --data-binary @plan.dwg https://YOUR-SERVICE/api/convert/dwg-to-dxf -o plan.dxf`.
   Without the key the route answers 503 and never runs open; a wrong key is 401.

## 2. The live API
In `apps/api-php/config/config.php` fill the `cad` block: `url` (the Railway address) and `key` (the same `CONVERT_API_KEY`). `GET /capabilities` then shows `features.dwg: true`. PHP needs the curl extension (on by default on Namecheap).

## 3. Your PC
`node tools/dwg-to-dxf.mjs plan.dwg` (local ODA, or the online one when `CAD_API_URL` + `CAD_API_KEY` are in `apps/web/.env`). `--local` forces the local ODA. `npm run dev` also uses the online converter when both are set.

Tests: `python -m pytest workers/dwg-convert` (a fake converter stands in for ODA).
