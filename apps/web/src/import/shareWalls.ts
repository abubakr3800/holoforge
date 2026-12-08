/** Moves facing walls of neighbouring rooms so they are exactly one wall thickness apart (one shared wall). */
type P = [number, number];

export function shareWalls(rooms: P[][], t: number, max = 0.45): P[][] {
  const out = rooms.map((r) => r.map((p) => [...p] as P));
  for (const axis of [0, 1] as const) {
    const other = 1 - axis;
    const edges = rooms.flatMap((ring, r) => ring.flatMap((a, i) => {
      const j = (i + 1) % ring.length, b = ring[j]!;
      if (Math.abs(a[axis] - b[axis]) > 1e-6 || Math.abs(a[other] - b[other]) < 0.3) return [];
      // Which side the room is on: probe just off the middle of the edge (even-odd test).
      const m = (a[other] + b[other]) / 2, probe = a[axis] + 0.01;
      const inside = ring.filter((p, k) => { const q = ring[(k + 1) % ring.length]!; return Math.abs(p[axis] - q[axis]) < 1e-6 && p[axis] > probe && m > Math.min(p[other], q[other]) && m < Math.max(p[other], q[other]); }).length % 2 === 1;
      return [{ r, i, j, at: a[axis], lo: Math.min(a[other], b[other]), hi: Math.max(a[other], b[other]), side: inside ? 1 : -1 }];
    }));
    const pairs = edges.flatMap((a) => edges.flatMap((b) => {
      const gap = b.at - a.at;
      return a.r !== b.r && a.side === -1 && b.side === 1 && gap > 0 && gap <= max && Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 0.3 ? [{ a, b, gap }] : [];
    })).sort((x, y) => x.gap - y.gap);
    const done = new Map<object, number>();
    for (const { a, b } of pairs) {
      if (done.has(a) && done.has(b)) continue;
      const left = done.get(a) ?? (done.has(b) ? done.get(b)! - t : (a.at + b.at - t) / 2);
      for (const [e, at] of [[a, left], [b, left + t]] as const) {
        if (done.has(e)) continue;
        done.set(e, at);
        out[e.r]![e.i]![axis] = out[e.r]![e.j]![axis] = +at.toFixed(3);
      }
    }
  }
  return out;
}
