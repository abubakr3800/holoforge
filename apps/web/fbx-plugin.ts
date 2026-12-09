/**
 * Dev-only: POST /__fbx takes a GLB (the physical-light export) and answers with an FBX made by Blender.
 *   - BLENDER_API_URL + BLENDER_API_KEY in apps/web/.env: the Railway service (workers/blender-convert), like CAD_API_URL for DWG.
 *   - otherwise Blender on this PC runs workers/blender-convert/blender_glb_to_fbx.py: BLENDER_PATH, then C:\Program Files\Blender Foundation\Blender *, then `blender` on the PATH.
 * Lights are written into the FBX by default; HF_FBX_LIGHTS=none in apps/web/.env leaves meshes and fixture empties only.
 * The live site reaches the same service through the PHP API (next step); until then there is no /__fbx there.
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { loadEnv } from 'vite';

const SCRIPT = join(import.meta.dirname, '../../workers/blender-convert/blender_glb_to_fbx.py');

function findBlender(configured?: string): string {
  if (configured) return configured;
  const root = 'C:\\Program Files\\Blender Foundation';
  if (existsSync(root)) {
    const found = readdirSync(root).map((d) => join(root, d, 'blender.exe')).filter((p) => existsSync(p)).sort().pop();
    if (found) return found;
  }
  return 'blender';
}

export const fbxPlugin = () => ({
  name: 'hf-fbx',
  configureServer(server: any) {
    server.middlewares.use('/__fbx', async (req: any, res: any) => {
      const fail = (code: number, msg: string) => { res.statusCode = code; res.end(msg); };
      // The custom header forces a CORS preflight, so other websites cannot call this.
      if (req.method !== 'POST' || req.headers['x-hf'] !== '1') return fail(403, 'forbidden');
      const env = loadEnv(server.config.mode, server.config.root, '');
      const lights = env.HF_FBX_LIGHTS?.trim() === 'none' ? 'none' : 'keep';
      const remote = env.BLENDER_API_URL?.trim().replace(/\/+$/, ''), key = env.BLENDER_API_KEY?.trim();
      let dir = '';
      try {
        const parts: Buffer[] = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > 200e6) return fail(413, 'GLB larger than 200 MB'); parts.push(c); }
        const body = Buffer.concat(parts);
        if (body.subarray(0, 4).toString() !== 'glTF') return fail(400, 'not a GLB file');
        if (remote && key) {
          const r = await fetch(`${remote}/api/convert/glb-to-fbx?lights=${lights}`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(body), signal: AbortSignal.timeout(300_000) });
          if (!r.ok) { let m = ''; try { m = ((await r.json()) as any).message; } catch { /* not json */ } return fail(502, m || `the converter answered HTTP ${r.status}`); }
          const rep = r.headers.get('x-hf-report'); if (rep) res.setHeader('x-hf-report', rep);
          res.setHeader('Content-Type', 'application/octet-stream');
          return res.end(Buffer.from(await r.arrayBuffer()));
        }
        dir = await mkdtemp(join(tmpdir(), 'hf-fbx-'));
        const src = join(dir, 'in.glb'), out = join(dir, 'out.fbx');
        await writeFile(src, body);
        let stdout = '';
        try {
          ({ stdout } = await promisify(execFile)(findBlender(env.BLENDER_PATH?.trim()), ['-b', '--factory-startup', '--python', SCRIPT, '--', src, out, '--lights', lights], { timeout: 180_000, maxBuffer: 50e6 }));
        } catch (e: any) {
          if (e.code === 'ENOENT') return fail(500, 'Blender not found; set BLENDER_PATH in apps/web/.env');
          const line = String(e.stdout ?? '').split('\n').find((l: string) => l.startsWith('HF_REPORT '));
          return fail(500, line ? `round trip failed: ${line.slice(10)}` : `Blender failed: ${String(e.stderr || e.message).slice(-400)}`);
        }
        const report = stdout.split('\n').find((l) => l.startsWith('HF_REPORT '))?.slice(10) ?? '{}';
        res.setHeader('x-hf-report', Buffer.from(report).toString('base64'));
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(await readFile(out));
      } catch (e) { fail(500, `conversion failed: ${(e as Error).message}`); }
      finally { if (dir) await rm(dir, { recursive: true, force: true }); }
    });
  },
});
