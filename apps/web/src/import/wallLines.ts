/** Picks the lines that can bound rooms from every layer: drops dimensions/text/hatch layers, door swings and door leaves, and far strays. */
import { bounds } from './dxf';

export interface Swing { hinge: [number, number]; ends: [[number, number], [number, number]]; first: number; end: number }
const SKIP = /dim|text|txt|hatch|anno|note|title|frame|border|defpoints|furn|equip|fixture|elec|light|plumb|sanit|hvac|ceil|grid|axis|center|ابعاد|أبعاد|نص|كتاب|تهشير|هاتش|اثاث|أثاث|عفش|كهرب|اضاء|إضاء|سباك|محور/i;

/** `s` is x1,y1,x2,y2 in metres (y up); swings use the same coordinates. Returns the kept segments, same layout. */
export function wallLines(s: ArrayLike<number>, layers: readonly string[], swings: readonly Swing[]): Float32Array {
  const drop = new Uint8Array(layers.length);
  layers.forEach((l, i) => { if (SKIP.test(l)) drop[i] = 1; });
  for (const w of swings) {
    const r = Math.hypot(w.ends[0][0] - w.hinge[0], w.ends[0][1] - w.hinge[1]);
    if (r < 0.55 || r > 1.4) continue;
    for (let i = w.first; i < w.end; i++) drop[i] = 1;
    // The leaf: a line from the hinge to one end of the swing (also the threshold line, which runs to the other end).
    const tol = Math.max(0.15 * r, 0.08), at = (x: number, y: number, p: [number, number]) => Math.hypot(x - p[0], y - p[1]) <= tol;
    for (let i = 0; i < layers.length; i++) {
      const k = i * 4, ax = s[k]!, ay = s[k + 1]!, bx = s[k + 2]!, by = s[k + 3]!;
      if (w.ends.some((e) => (at(ax, ay, w.hinge) && at(bx, by, e)) || (at(bx, by, w.hinge) && at(ax, ay, e)))) drop[i] = 1;
    }
  }
  const [x0, y0, x1, y1] = bounds(s);
  const mx = (x1 - x0) * 0.05, my = (y1 - y0) * 0.05;
  const ok = (x: number, y: number) => x >= x0 - mx && x <= x1 + mx && y >= y0 - my && y <= y1 + my;
  const out: number[] = [];
  for (let i = 0; i < layers.length; i++) {
    const k = i * 4;
    if (!drop[i] && ok(s[k]!, s[k + 1]!) && ok(s[k + 2]!, s[k + 3]!)) out.push(s[k]!, s[k + 1]!, s[k + 2]!, s[k + 3]!);
  }
  return Float32Array.from(out);
}
