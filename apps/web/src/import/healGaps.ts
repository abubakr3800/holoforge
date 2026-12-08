/**
 * Sloppy CAD: wall lines that stop a few cm short of the line they should meet (corners, T junctions) leave the room "open".
 * This finds every loose line end and returns short connector segments (x1,y1,x2,y2, same units as the input) that close the gap:
 *  - two loose ends whose lines cross within `gap` of both -> both are extended to the crossing (a clean square corner);
 *  - two loose ends facing each other along the same line -> joined;
 *  - a loose end that points at another line within `gap` -> extended to touch it.
 * The input is not changed; the connectors are meant to be drawn together with it.
 */
type P = [number, number];
interface End { seg: number; p: P; u: P }   // loose end, and the unit direction pointing away from its line

const TOUCH = 0.003;

function distToSeg(px: number, py: number, s: ArrayLike<number>, k: number): number {
  const ax = s[k]!, ay = s[k + 1]!, dx = s[k + 2]! - ax, dy = s[k + 3]! - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const unit = (s: ArrayLike<number>, k: number): P => { const l = Math.hypot(s[k + 2]! - s[k]!, s[k + 3]! - s[k + 1]!) || 1; return [(s[k + 2]! - s[k]!) / l, (s[k + 3]! - s[k + 1]!) / l]; };

export function healGaps(s: ArrayLike<number>, gap: number): number[] {
  const n = Math.floor(s.length / 4);
  if (n < 2 || !(gap > 0)) return [];
  gap *= 1.02; // float slack
  const cs = Math.max(gap * 2, 0.25), key = (i: number, j: number) => `${i},${j}`;
  const grid = new Map<string, number[]>(), big: number[] = [];
  const put = (m: Map<string, number[]>, i: number, j: number, v: number) => { const k = key(i, j), l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
  for (let i = 0; i < n; i++) {
    const k = i * 4, x0 = Math.min(s[k]!, s[k + 2]!), x1 = Math.max(s[k]!, s[k + 2]!), y0 = Math.min(s[k + 1]!, s[k + 3]!), y1 = Math.max(s[k + 1]!, s[k + 3]!);
    const ci0 = Math.floor((x0 - gap) / cs), ci1 = Math.floor((x1 + gap) / cs), cj0 = Math.floor((y0 - gap) / cs), cj1 = Math.floor((y1 + gap) / cs);
    if ((ci1 - ci0 + 1) * (cj1 - cj0 + 1) > 2500) { big.push(i); continue; }
    for (let a = ci0; a <= ci1; a++) for (let b = cj0; b <= cj1; b++) put(grid, a, b, i);
  }
  const near = (x: number, y: number): number[] => { const l = grid.get(key(Math.floor(x / cs), Math.floor(y / cs))); return l ? (big.length ? [...l, ...big] : l) : big; };

  // 1. loose ends: not touching any other line
  const ends: End[] = [];
  for (let i = 0; i < n; i++) {
    const k = i * 4, len = Math.hypot(s[k + 2]! - s[k]!, s[k + 3]! - s[k + 1]!);
    if (len < 0.02) continue;
    const ux = (s[k + 2]! - s[k]!) / len, uy = (s[k + 3]! - s[k + 1]!) / len;
    for (const [px, py, dx, dy] of [[s[k]!, s[k + 1]!, -ux, -uy], [s[k + 2]!, s[k + 3]!, ux, uy]] as const) {
      // anchored = touches a line that crosses this one; touching only a duplicate or a continuation of the same line leaves the end loose
      if (near(px, py).some((j) => j !== i && distToSeg(px, py, s, j * 4) < TOUCH && Math.abs(ux * unit(s, j * 4)[1] - uy * unit(s, j * 4)[0]) > 0.25)) continue;
      ends.push({ seg: i, p: [px, py], u: [dx, dy] });
    }
  }
  if (!ends.length) return [];
  const eg = new Map<string, number[]>();
  ends.forEach((e, i) => put(eg, Math.floor(e.p[0] / cs), Math.floor(e.p[1] / cs), i));

  const out: number[] = [], paired = new Set<number>();
  const add = (a: P, b: P) => { if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-4) out.push(a[0], a[1], b[0], b[1]); };
  // 2. loose end with loose end
  ends.forEach((e1, i) => {
    if (paired.has(i)) return;
    const ci = Math.floor(e1.p[0] / cs), cj = Math.floor(e1.p[1] / cs);
    let best: { j: number; q?: P; score: number } | null = null;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of eg.get(key(ci + a, cj + b)) ?? []) {
      const e2 = ends[j]!;
      if (j === i || e2.seg === e1.seg || paired.has(j)) continue;
      const d = Math.hypot(e2.p[0] - e1.p[0], e2.p[1] - e1.p[1]);
      if (d > gap * 1.5) continue;
      const cr = e1.u[0] * e2.u[1] - e1.u[1] * e2.u[0];
      if (Math.abs(cr) > 0.25) { // lines cross: where?
        const dx = e2.p[0] - e1.p[0], dy = e2.p[1] - e1.p[1];
        const t1 = (dx * e2.u[1] - dy * e2.u[0]) / cr, t2 = (dx * e1.u[1] - dy * e1.u[0]) / cr;
        if (t1 >= -0.01 && t1 <= gap && t2 >= -0.01 && t2 <= gap && (!best || t1 + t2 < best.score)) best = { j, q: [e1.p[0] + e1.u[0] * t1, e1.p[1] + e1.u[1] * t1], score: t1 + t2 };
      } else if (e1.u[0] * e2.u[0] + e1.u[1] * e2.u[1] < -0.9) { // facing each other on one line
        const off = Math.abs((e2.p[0] - e1.p[0]) * e1.u[1] - (e2.p[1] - e1.p[1]) * e1.u[0]);
        if (off < 0.05 && (!best || d + gap < best.score)) best = { j, score: d + gap }; // a crossing (corner) is preferred to a straight join
      }
    }
    if (!best) return;
    paired.add(i); paired.add(best.j);
    const e2 = ends[best.j]!;
    if (best.q) { add(e1.p, best.q); add(e2.p, best.q); } else add(e1.p, e2.p);
  });
  // 3. loose end that points at a line
  ends.forEach((e, i) => {
    if (paired.has(i)) return;
    let best = gap + 1e-9, hit: P | null = null;
    const ci = Math.floor(e.p[0] / cs), cj = Math.floor(e.p[1] / cs), seen = new Set<number>();
    for (const j of [...(grid.get(key(ci, cj)) ?? []), ...big]) {
      if (j === e.seg || seen.has(j)) continue;
      seen.add(j);
      const k = j * 4, ax = s[k]!, ay = s[k + 1]!, bx = s[k + 2]! - ax, by = s[k + 3]! - ay, cr = e.u[0] * by - e.u[1] * bx;
      if (Math.abs(cr) < 0.25 * Math.hypot(bx, by)) continue; // (nearly) parallel
      const dx = ax - e.p[0], dy = ay - e.p[1];
      const t = (dx * by - dy * bx) / cr, w = (dx * e.u[1] - dy * e.u[0]) / cr;
      if (t >= 0 && t < best && w >= -0.01 && w <= 1.01) { best = t; hit = [e.p[0] + e.u[0] * t, e.p[1] + e.u[1] * t]; }
    }
    if (hit) add(e.p, hit);
  });
  return out;
}
