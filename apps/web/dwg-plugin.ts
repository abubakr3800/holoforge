/** Dev-only: POST /__dwg converts a DWG to DXF with the ODA File Converter installed on this PC (set ODA_PATH to override). */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { loadEnv } from 'vite';
import { drawDataToDxf } from './src/import/drawData.ts';

function findOda(configured?: string): string | undefined {
  if (configured) return configured;
  const root = 'C:\\Program Files\\ODA';
  if (!existsSync(root)) return undefined;
  return readdirSync(root).map((d) => join(root, d, 'ODAFileConverter.exe')).filter((p) => existsSync(p)).sort().pop();
}

/** Uses the deployed cad-analyzer API as it is: upload the DWG, read its draw-data, and rebuild a minimal DXF from it (with mirrored items put back). */
async function viaCadAnalyzer(base: string, dwg: Buffer): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(dwg)]), 'drawing.dwg');
  const up: any = await (await fetch(`${base}/api/cad/upload`, { method: 'POST', body: form, signal: AbortSignal.timeout(300_000) })).json();
  if (up.status !== 'success') throw new Error(up.message ?? 'upload failed');
  // The service keeps sessions in one worker's memory, so another worker may answer "unknown session": try again.
  let data: any;
  for (let i = 0; i < 12 && !data; i++) {
    const r = await fetch(`${base}/api/cad/draw-data/${up.session_id}`, { signal: AbortSignal.timeout(300_000) });
    if (r.ok) data = ((await r.json()) as any).draw_data;
    else if (r.status !== 404) throw new Error(`draw-data: HTTP ${r.status}`);
  }
  if (!data) throw new Error('the service lost the upload session, try again');

  return drawDataToDxf(data);
}

/** The real converter (workers/dwg-convert): ODA runs on the server and the answer is the full DXF, so arcs, closed polylines and mirrored blocks are exact. Null when that server is older and has no such route. */
async function viaConvertEndpoint(base: string, key: string, dwg: Buffer): Promise<string | null> {
  const r = await fetch(`${base}/api/convert/dwg-to-dxf`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(dwg), signal: AbortSignal.timeout(300_000) });
  if (r.status === 404 || r.status === 405) return null;
  if (!r.ok) { let m = ''; try { m = ((await r.json()) as any).message; } catch { /* not json */ } throw new Error(m || `the converter answered HTTP ${r.status}`); }
  return r.text();
}

export const dwgPlugin = () => ({
  name: 'hf-dwg',
  configureServer(server: any) {
    server.middlewares.use('/__dwg', async (req: any, res: any) => {
      const fail = (code: number, msg: string) => { res.statusCode = code; res.end(msg); };
      // The custom header forces a CORS preflight, so other websites cannot call this.
      if (req.method !== 'POST' || req.headers['x-hf'] !== '1') return fail(403, 'forbidden');
      const env = loadEnv(server.config.mode, server.config.root, '');
      const remote = env.CAD_API_URL?.replace(/\/+$/, '');
      const oda = remote ? '' : findOda(env.ODA_PATH);
      if (!remote && !oda) return fail(500, 'ODA File Converter not found; set ODA_PATH');
      let dir = '';
      try {
        const parts: Buffer[] = []; let size = 0;
        for await (const c of req) { size += c.length; if (size > 50e6) return fail(413, 'DWG larger than 50 MB'); parts.push(c); }
        const body = Buffer.concat(parts);
        if (body.subarray(0, 4).toString() !== 'AC10') return fail(400, 'not a DWG file');
        if (remote) {
          const key = env.CAD_API_KEY?.trim();
          const dxf = key ? await viaConvertEndpoint(remote, key, body) : null;
          return res.end(dxf ?? await viaCadAnalyzer(remote, body));
        }
        dir = await mkdtemp(join(tmpdir(), 'hf-dwg-'));
        const src = join(dir, 'in'), out = join(dir, 'out');
        await mkdir(src); await mkdir(out);
        await writeFile(join(src, 'a.dwg'), body);
        await promisify(execFile)(oda!, [src, out, 'ACAD2018', 'DXF', '0', '1', '*.DWG'], { timeout: 120_000 });
        res.end(await readFile(join(out, 'a.dxf')));
      } catch (e) { fail(500, `conversion failed: ${(e as Error).message}`); }
      finally { if (dir) await rm(dir, { recursive: true, force: true }); }
    });
  },
});
