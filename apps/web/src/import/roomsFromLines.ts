import { healGaps } from './healGaps';
/** Wall lines -> room outlines: draw the lines on a 5 cm grid, close door gaps, then every enclosed free area is a room. */
type P = [number, number];
const C = 0.05, DOOR = Math.round(1.3 / C), RUN = 3;

export interface RoomOptions {
  /** Smallest room kept, m². */
  minArea?: number;
  /** Largest gap between two wall ends that is still treated as closed (sloppy corners in the CAD file), metres. */
  gap?: number;
}

const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const segHit = (a: P, b: P, c: P, d: P) => { const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b); return d1 * d2 < 0 && d3 * d4 < 0; };
function isSimpleRing(r: P[]): boolean {
  for (let i = 0; i < r.length; i++) for (let j = i + 2; j < r.length; j++) {
    if (i === 0 && j === r.length - 1) continue;
    if (segHit(r[i]!, r[(i + 1) % r.length]!, r[j]!, r[(j + 1) % r.length]!)) return false;
  }
  return true;
}

/** Douglas-Peucker on a closed ring: a staircase left by the grid on a slanted wall becomes one straight edge. */
function simplifyRing(ring: P[], tol: number): P[] {
  if (ring.length < 8) return ring;
  const dist = (p: P, a: P, b: P) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return l ? Math.abs(cross(a, b, p)) / l : Math.hypot(p[0] - a[0], p[1] - a[1]); };
  const run = (pts: P[]): P[] => {
    if (pts.length < 3) return pts;
    let k = -1, m = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = dist(pts[i]!, pts[0]!, pts[pts.length - 1]!); if (d > m) { m = d; k = i; } }
    return m > tol ? [...run(pts.slice(0, k + 1)).slice(0, -1), ...run(pts.slice(k))] : [pts[0]!, pts[pts.length - 1]!];
  };
  let far = 0, fd = 0;
  for (let i = 1; i < ring.length; i++) { const d = Math.hypot(ring[i]![0] - ring[0]![0], ring[i]![1] - ring[0]![1]); if (d > fd) { fd = d; far = i; } }
  const a = run(ring.slice(0, far + 1)), b = run([...ring.slice(far), ring[0]!]);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 && isSimpleRing(out) ? out : ring;
}

/** Moves every edge outward by d (mitred corners): the free area stops half a wall cell short of the drawn line, this puts it back. */
function growRing(ring: P[], d: number): P[] {
  const n = ring.length, area = ring.reduce((t, p, i) => { const q = ring[(i + 1) % n]!; return t + p[0] * q[1] - q[0] * p[1]; }, 0);
  const sgn = area > 0 ? 1 : -1;
  const nrm = (a: P, b: P): P => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [sgn * (b[1] - a[1]) / l, -sgn * (b[0] - a[0]) / l]; };
  const out = ring.map((p, i): P => {
    const a = nrm(ring[(i + n - 1) % n]!, p), b = nrm(p, ring[(i + 1) % n]!), k = 1 + a[0] * b[0] + a[1] * b[1];
    return k < 0.3 ? p : [p[0] + ((a[0] + b[0]) / k) * d, p[1] + ((a[1] + b[1]) / k) * d];
  });
  return isSimpleRing(out) ? out : ring;
}

/** `s` is x1,y1,x2,y2 in metres with y up; the result is in plan coordinates [x, z = -y]. */
export function roomsFromLines(s0: ArrayLike<number>, opts: RoomOptions = {}): P[][] {
  const minArea = opts.minArea ?? 1.5;
  const s = Float64Array.from([...Array.from(s0), ...healGaps(s0, opts.gap ?? 0.2)]);
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < s.length; i += 2) { a = Math.min(a, s[i]!); c = Math.max(c, s[i]!); b = Math.min(b, -s[i + 1]!); d = Math.max(d, -s[i + 1]!); }
  const W = Math.ceil((c - a) / C) + 3, H = Math.ceil((d - b) / C) + 3;
  if (!(W * H > 0) || W * H > 16e6) throw new Error('Wall layers cover too large an area; check the units or the layers');
  const g = new Uint8Array(W * H); // 1 = wall
  for (let i = 0; i < s.length; i += 4) {
    const x = (s[i]! - a) / C + 1, y = (-s[i + 1]! - b) / C + 1, dx = (s[i + 2]! - a) / C + 1 - x, dy = (-s[i + 3]! - b) / C + 1 - y;
    const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2) || 1;
    for (let k = 0; k <= n; k++) g[Math.round(y + (dy * k) / n) * W + Math.round(x + (dx * k) / n)] = 1;
  }
  // A door gap sits between two wall runs in the same direction, so corridors (between perpendicular walls) stay open.
  const src = g.slice();
  const closeRuns = (lines: number, len: number, at: (l: number, i: number) => number) => {
    for (let l = 0; l < lines; l++) for (let i = 0, run = 0, prevEnd = -1, prevRun = 0; i <= len; i++) {
      if (i < len && src[at(l, i)]) { run++; continue; }
      if (!run) continue;
      const start = i - run;
      if (run >= RUN) {
        if (prevRun && start - prevEnd <= DOOR) for (let k = prevEnd; k < start; k++) g[at(l, k)] = 1;
        prevEnd = i; prevRun = run;
      }
      run = 0;
    }
  };
  closeRuns(H, W, (l, i) => l * W + i);
  closeRuns(W, H, (l, i) => i * W + l);

  const seen = new Uint8Array(W * H), rooms: P[][] = [];
  for (let s0 = 0; s0 < g.length; s0++) {
    if (g[s0] || seen[s0]) continue;
    const cells = [s0]; seen[s0] = 1;
    let border = false;
    for (let h = 0; h < cells.length; h++) {
      const p = cells[h]!, x = p % W, y = (p - x) / W;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { border = true; }
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < g.length && !g[q] && !seen[q]) { seen[q] = 1; cells.push(q); }
    }
    if (border || cells.length * C * C < minArea) continue;
    // Boundary edges between grid corners, then chain them into loops.
    const inside = new Set(cells), next = new Map<number, number[]>(), V = W + 1;
    const edge = (u: number, v: number) => { const l = next.get(u); if (l) l.push(v); else next.set(u, [v]); };
    for (const p of cells) {
      const x = p % W, y = (p - x) / W, k = y * V + x;
      if (!inside.has(p - W)) edge(k, k + 1);
      if (!inside.has(p + 1)) edge(k + 1, k + 1 + V);
      if (!inside.has(p + W)) edge(k + 1 + V, k + V);
      if (!inside.has(p - 1)) edge(k + V, k);
    }
    let best: P[] = [], bestArea = 0;
    for (const [start, out] of next) {
      while (out.length) {
        const loop: P[] = [];
        let k = start;
        do { loop.push([k % V, Math.floor(k / V)]); k = next.get(k)!.pop()!; } while (k !== start && k !== undefined);
        const area = Math.abs(loop.reduce((t, p, i) => { const q = loop[(i + 1) % loop.length]!; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
        if (area > bestArea) { best = loop; bestArea = area; }
      }
    }
    if (cells.length < bestArea * 0.3) continue; // a ring around a building, not a room
    if ((cells.length * 2) / best.length < 0.35 / C) continue; // thin strip, e.g. inside a double-line wall
    const ring = best.filter((p, i) => { const q = best[(i + best.length - 1) % best.length]!, r = best[(i + 1) % best.length]!; return (p[0] - q[0]) * (r[1] - p[1]) !== (p[1] - q[1]) * (r[0] - p[0]); });
    const clean = growRing(simplifyRing(ring, 1.5), 0.5); // grid units
    rooms.push(clean.map(([x, y]) => [+(a + (x - 1.5) * C).toFixed(3), +(b + (y - 1.5) * C).toFixed(3)]));
  }
  // A shape standing free inside a room (bed, table, island) is furniture, not a room.
  const inPoly = (p: P, ring: P[]) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i]!, b = ring[j]!; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  return rooms.filter((r, i) => !rooms.some((o, j) => j !== i && r.every((p) => inPoly(p, o))));
}
