#!/usr/bin/env node
// Converts DWG files to DXF, either with the ODA File Converter installed on this PC or through the online converter.
//   node tools/dwg-to-dxf.mjs plan.dwg                 -> plan.dxf next to it
//   node tools/dwg-to-dxf.mjs a.dwg b.dwg --out dxf/   -> dxf/a.dxf, dxf/b.dxf
//   add --local to use the ODA on this PC even when the online converter is set up
// Settings (environment, or apps/web/.env): ODA_PATH = full path of ODAFileConverter (found by itself when it is in the usual place);
// CAD_API_URL + CAD_API_KEY = use the online converter (workers/dwg-convert) instead. The online one wins when both are set.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

export function findOda(env = process.env) {
  if (env.ODA_PATH) return env.ODA_PATH;
  const roots = ['C:\\Program Files\\ODA', 'C:\\Program Files (x86)\\ODA'];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const hit = readdirSync(root).map((d) => join(root, d, 'ODAFileConverter.exe')).filter(existsSync).sort().pop();
    if (hit) return hit;
  }
  return ['/Applications/ODAFileConverter.app/Contents/MacOS/ODAFileConverter', '/usr/bin/ODAFileConverter', '/opt/ODAFileConverter/ODAFileConverter', '/usr/local/bin/ODAFileConverter'].find(existsSync);
}

/** The DWG header ("AC10xx") is checked so that a wrong file fails here, not deep inside the converter. */
const isDwg = (buf) => buf.subarray(0, 3).toString('latin1') === 'AC1';

export async function convertLocal(oda, dwg) {
  const dir = await mkdtemp(join(tmpdir(), 'hf-dwg-'));
  try {
    const src = join(dir, 'in'), out = join(dir, 'out');
    await mkdir(src); await mkdir(out);
    await writeFile(join(src, 'a.dwg'), dwg);
    // input folder, output folder, output version, output type, recurse, audit, filter
    await promisify(execFile)(oda, [src, out, 'ACAD2018', 'DXF', '0', '1', '*.DWG'], { timeout: 120_000 });
    const dxf = join(out, 'a.dxf');
    if (!existsSync(dxf)) throw new Error('the converter could not read this DWG');
    return await readFile(dxf);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function convertRemote(base, key, dwg) {
  const r = await fetch(`${base.replace(/\/+$/, '')}/api/convert/dwg-to-dxf`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/octet-stream' }, body: dwg, signal: AbortSignal.timeout(300_000),
  });
  if (!r.ok) {
    let msg = ''; try { msg = (await r.json()).message; } catch { /* not json */ }
    throw new Error(msg || `the online converter answered HTTP ${r.status}`);
  }
  return Buffer.from(await r.arrayBuffer());
}

async function main(argv) {
  const files = [], opts = {};
  for (let i = 0; i < argv.length; i++) { if (argv[i] === '--out') opts.out = argv[++i]; else if (argv[i] === '--local') opts.local = true; else if (argv[i] === '-h' || argv[i] === '--help') opts.help = true; else files.push(argv[i]); }
  if (opts.help || !files.length) { console.log('Usage: node tools/dwg-to-dxf.mjs file.dwg [more.dwg] [--out folder] [--local]'); return opts.help ? 0 : 1; }
  loadEnvFile(join(here, '..', 'apps', 'web', '.env'));
  const url = opts.local ? undefined : process.env.CAD_API_URL, key = opts.local ? undefined : process.env.CAD_API_KEY, oda = url && key ? undefined : findOda();
  if (!url && !oda) { console.error('No converter: install the ODA File Converter (set ODA_PATH if it is somewhere unusual), or set CAD_API_URL and CAD_API_KEY.'); return 2; }
  if (url && !key && !opts.local) console.error('CAD_API_URL is set but CAD_API_KEY is not; using the local ODA converter.');
  const useRemote = Boolean(url && key), local = useRemote ? undefined : (oda ?? findOda());
  if (!useRemote && !local) { console.error('No local ODA converter found.'); return 2; }
  if (opts.out) await mkdir(opts.out, { recursive: true });
  let bad = 0;
  for (const f of files) {
    const target = join(opts.out ?? dirname(resolve(f)), basename(f, extname(f)) + '.dxf');
    try {
      const dwg = await readFile(f);
      if (!isDwg(dwg)) throw new Error('not a DWG file');
      const dxf = useRemote ? await convertRemote(url, key, dwg) : await convertLocal(local, dwg);
      await writeFile(target, dxf);
      console.log(`${f} -> ${target} (${(dxf.length / 1024).toFixed(0)} KB)`);
    } catch (e) { bad++; console.error(`${f}: ${e.message}`); }
  }
  return bad ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
