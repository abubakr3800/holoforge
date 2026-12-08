/** DXF underlay: parses ASCII DXF into 2D segments (metres, centred on the origin). Kept in memory only; not saved with the project. */
type E = { type: string; g: [number, string][] };
export let underlay: Float32Array | null = null; // x1,y1,x2,y2,... with y up (plan z = -y)
export const setUnderlay = (u: Float32Array | null) => { underlay = u; };

const num = (e: E, c: number, d = 0) => { const p = e.g.find((x) => x[0] === c); return p ? Number(p[1]) : d; };
const str = (e: E, c: number) => e.g.find((x) => x[0] === c)?.[1] ?? '';

/** arcSegs: for each quarter arc in `arcs`, the [first, end) range of its segments in `segs` (so the swing can be left out of walls). */
export function parseDxf(text: string): { segs: number[]; layers: string[]; arcs: number[]; arcSegs: number[]; unit: number } {
  const l = text.split(/\r?\n/);
  const blocks = new Map<string, { x: number; y: number; items: E[] }>();
  const top: E[] = [];
  let section = '', cur: E | null = null, block: E[] | null = null, insunits = 0, header = '';
  const flush = () => {
    if (!cur) return;
    if (cur.type === 'BLOCK') { block = []; blocks.set(str(cur, 2), { x: num(cur, 10), y: num(cur, 20), items: block }); }
    else if (cur.type === 'ENDBLK') block = null;
    else if (section === 'BLOCKS') block?.push(cur);
    else if (section === 'ENTITIES') top.push(cur);
    cur = null;
  };
  for (let i = 0; i + 1 < l.length; i += 2) {
    const c = Number(l[i]), v = l[i + 1]!.trim();
    if (c === 0) { flush(); if (v !== 'SECTION' && v !== 'ENDSEC') cur = { type: v, g: [] }; else if (v === 'ENDSEC') section = ''; }
    else if (c === 2 && !cur && !section) section = v;
    else if (c === 9) header = v;
    else if (header === '$INSUNITS' && c === 70) { insunits = Number(v); header = ''; }
    else cur?.g.push([c, v]);
  }
  flush();

  const segs: number[] = [], layers: string[] = [], arcs: number[] = [], arcSegs: number[] = []; // arcs: hinge, end, end
  type T = (x: number, y: number) => [number, number];
  const walk = (items: E[], t: T, depth: number, parent = '0') => {
    let layer = parent;
    let f: T = t, poly: { closed: boolean; p: [number, number][] } | null = null;
    const seg = (a: number, b: number, c: number, d: number) => { if (segs.length < 2_000_000) { segs.push(...f(a, b), ...f(c, d)); layers.push(layer); } };
    for (const e of items) {
      if (e.type !== 'VERTEX' && e.type !== 'SEQEND') layer = str(e, 8) && str(e, 8) !== '0' ? str(e, 8) : parent;
      // Mirrored entities (extrusion Z = -1) store X negated; LINE is already in world coordinates.
      f = num(e, 230, 1) < 0 && e.type !== 'LINE' ? (x, y) => t(-x, y) : t;
      if (e.type === 'POLYLINE') { poly = { closed: (num(e, 70) & 1) === 1, p: [] }; if (num(e, 70) & 80) poly = null; continue; }
      if (e.type === 'VERTEX') { poly?.p.push([num(e, 10), num(e, 20)]); continue; }
      if (e.type === 'SEQEND') {
        if (poly) for (let i = 0; i < poly.p.length - (poly.closed ? 0 : 1); i++) seg(...poly.p[i]!, ...poly.p[(i + 1) % poly.p.length]!);
        poly = null; continue;
      }
      if (e.type === 'LINE') seg(num(e, 10), num(e, 20), num(e, 11), num(e, 21));
      else if (e.type === 'LWPOLYLINE') {
        const p: [number, number][] = [];
        for (const [c, v] of e.g) { if (c === 10) p.push([Number(v), 0]); else if (c === 20 && p.length) p[p.length - 1]![1] = Number(v); }
        const n = num(e, 70) & 1 ? p.length : p.length - 1;
        for (let i = 0; i < n; i++) seg(...p[i]!, ...p[(i + 1) % p.length]!);
      } else if (e.type === 'ARC' || e.type === 'CIRCLE') {
        const x = num(e, 10), y = num(e, 20), r = num(e, 40);
        const a = e.type === 'ARC' ? num(e, 50) : 0;
        const sweep = e.type === 'ARC' ? ((num(e, 51) - a) % 360 + 360) % 360 : 360;
        const n = Math.max(2, Math.ceil(sweep / 10));
        const at = (i: number): [number, number] => { const q = (a + (sweep * i) / n) * Math.PI / 180; return [x + r * Math.cos(q), y + r * Math.sin(q)]; };
        const first = layers.length;
        for (let i = 0; i < n; i++) seg(...at(i), ...at(i + 1));
        if (sweep >= 70 && sweep <= 100) { arcs.push(...f(x, y), ...f(...at(0)), ...f(...at(n))); arcSegs.push(first, layers.length); }
      } else if (e.type === 'INSERT' && depth < 8) {
        const b = blocks.get(str(e, 2));
        if (!b) continue;
        const place = f, q = num(e, 50) * Math.PI / 180, sx = num(e, 41, 1), sy = num(e, 42, 1);
        walk(b.items, (x, y) => { const u = (x - b.x) * sx, w = (y - b.y) * sy; return place(num(e, 10) + u * Math.cos(q) - w * Math.sin(q), num(e, 20) + u * Math.sin(q) + w * Math.cos(q)); }, depth + 1, layer);
      }
    }
  };
  walk(top, (x, y) => [x, y], 0);
  const known: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };
  let size = 0;
  for (let i = 2; i < segs.length; i += 2) size = Math.max(size, Math.abs(segs[i]! - segs[0]!), Math.abs(segs[i + 1]! - segs[1]!));
  return { segs, layers, arcs, arcSegs, unit: known[insunits] ?? (size > 2000 ? 0.001 : size > 200 ? 0.01 : 1) };
}

/** Bounds of x,y pairs that ignores far-away stray entities (outside the 1-99% range plus a quarter). */
export function bounds(p: ArrayLike<number>): [number, number, number, number] {
  const axis = (o: number): [number, number] => {
    const v = Float64Array.from({ length: p.length / 2 }, (_, i) => p[i * 2 + o]!).sort();
    const lo = v[Math.floor((v.length - 1) * 0.01)]!, hi = v[Math.ceil((v.length - 1) * 0.99)]!, m = (hi - lo) * 0.25;
    return [v.find((x) => x >= lo - m)!, v.filter((x) => x <= hi + m).at(-1)!];
  };
  const [a, c] = axis(0), [b, d] = axis(1);
  return [a, b, c, d];
}

export function toUnderlay(segs: number[], unit: number): { data: Float32Array; w: number; d: number } {
  const [a, b, c, d] = bounds(segs);
  const data = new Float32Array(segs.length);
  for (let i = 0; i < segs.length; i += 2) { data[i] = (segs[i]! - (a + c) / 2) * unit; data[i + 1] = (segs[i + 1]! - (b + d) / 2) * unit; }
  return { data, w: (c - a) * unit, d: (d - b) * unit };
}

/**
 * Reads a .dxf, or turns a .dwg into one: on `npm run dev` the local dev server runs ODA File Converter;
 * on the live site `convert` sends it to the API (/convert/dwg), which needs a signed-in user.
 */
export async function readCad(file: File, convert?: (f: File) => Promise<string>): Promise<string> {
  if (!/\.dwg$/i.test(file.name)) return file.text();
  if (!import.meta.env.DEV) {
    if (!convert) throw new Error(document.documentElement.lang === 'ar' ? 'سجّل الدخول عشان تحوّل ملفات DWG (أو ارفع DXF)' : 'Sign in to convert DWG files (or upload a DXF)');
    return convert(file);
  }
  const r = await fetch('/__dwg', { method: 'POST', headers: { 'x-hf': '1' }, body: file });
  if (!r.ok) throw new Error((await r.text()).slice(0, 200) || `HTTP ${r.status}`);
  return r.text();
}
