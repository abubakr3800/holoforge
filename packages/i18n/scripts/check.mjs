// CI gate: every key exists in every locale, no extra keys, ICU placeholders/plural variables match.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../locales/', import.meta.url));
const locales = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), JSON.parse(readFileSync(dir + f, 'utf8'))]));

const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));
// Variables used by a message: {name} and the first arg of {name, plural, ...}; plural branches ignored.
const vars = (s) => { const out = new Set(); let depth = 0, cur = ''; for (const ch of s) { if (ch === '{') { depth++; cur = ''; } else if (ch === '}') { depth--; } else if (depth === 1) cur += ch; if (depth === 1 && (ch === ',' || ch === '}')) { /* captured below */ } }
  for (const m of s.matchAll(/\{\s*([a-zA-Z_][\w]*)\s*(?:,|\})/g)) out.add(m[1]); return [...out].sort(); };

const base = 'en';
const ref = new Map(flat(locales[base]));
let problems = 0;
const fail = (m) => { problems++; console.error('✗ ' + m); };

for (const [name, data] of Object.entries(locales)) {
  const got = new Map(flat(data));
  for (const k of ref.keys()) if (!got.has(k)) fail(`${name}: missing key ${k}`);
  for (const k of got.keys()) if (!ref.has(k)) fail(`${name}: extra key ${k}`);
  for (const [k, v] of got) {
    if (typeof v !== 'string' || v.trim() === '') { fail(`${name}: empty value ${k}`); continue; }
    if (ref.has(k) && JSON.stringify(vars(v)) !== JSON.stringify(vars(ref.get(k)))) fail(`${name}: placeholder mismatch in ${k}: ${vars(v)} vs ${vars(ref.get(k))}`);
    const opens = (v.match(/\{/g) || []).length, closes = (v.match(/\}/g) || []).length;
    if (opens !== closes) fail(`${name}: unbalanced braces in ${k}`);
  }
}
if (problems) { console.error(`\n${problems} problem(s)`); process.exit(1); }
console.log(`i18n OK: ${Object.keys(locales).join(', ')} · ${ref.size} keys each`);
