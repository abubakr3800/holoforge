/**
 * cad-analyzer's /api/cad/draw-data -> a minimal DXF that parseDxf reads.
 *
 * The service sends LWPOLYLINE points and ARC/CIRCLE centres in each entity's own plane (OCS) and drops the plane,
 * so anything drawn mirrored (extrusion Z = -1, e.g. a block inserted with a negative scale) arrives with X negated,
 * often hundreds of metres away from the plan. LINEs come in true world coordinates, so they are the reference:
 * each polyline / arc / circle is kept or mirrored back, whichever puts it inside the drawing and on the line ends.
 */
type Pt = [number, number];
interface Item { type: 'LINE' | 'POLYLINE' | 'ARC' | 'CIRCLE'; layer: string; p: Pt[]; r?: number; a0?: number; a1?: number }

const pctl = (v: number[], q: number) => v[Math.min(v.length - 1, Math.max(0, Math.round((v.length - 1) * q)))]!;

function flatten(list: any[], parent: string, out: Item[]): void {
  for (const e of list ?? []) {
    const layer = e.layer && e.layer !== '0' ? String(e.layer) : parent;
    if (e.type === 'BLOCK') flatten(e.entities, layer, out);
    else if (e.type === 'LINE' && e.start && e.end) out.push({ type: 'LINE', layer, p: [[+e.start[0], +e.start[1]], [+e.end[0], +e.end[1]]] });
    else if (e.type === 'POLYLINE' && e.points?.length >= 2) out.push({ type: 'POLYLINE', layer, p: e.points.map((q: number[]) => [+q[0]!, +q[1]!] as Pt) });
    else if (e.type === 'ARC' && e.center) out.push({ type: 'ARC', layer, p: [[+e.center[0], +e.center[1]]], r: +e.radius, a0: +e.start_angle, a1: +e.end_angle });
    else if (e.type === 'CIRCLE' && e.center) out.push({ type: 'CIRCLE', layer, p: [[+e.center[0], +e.center[1]]], r: +e.radius });
  }
}

/** Points that matter for matching: polyline vertices, arc end points, circle centre. */
function keyPoints(it: Item, flip: boolean): Pt[] {
  const s = flip ? -1 : 1;
  if (it.type === 'ARC') {
    const [cx, cy] = it.p[0]!, r = it.r!;
    const ends = [it.a0!, it.a1!].map((a) => (flip ? 180 - a : a) * Math.PI / 180);
    return [[s * cx, cy], ...ends.map((q) => [s * cx + r * Math.cos(q), cy + r * Math.sin(q)] as Pt)];
  }
  return it.p.map(([x, y]) => [s * x, y]);
}

export function mirrorFix(items: Item[]): number {
  const lines = items.filter((i) => i.type === 'LINE').flatMap((i) => i.p);
  const ref = lines.length >= 8 ? lines : items.flatMap((i) => i.p);
  if (!ref.length) return 0;
  const xs = ref.map((p) => p[0]).sort((a, b) => a - b), ys = ref.map((p) => p[1]).sort((a, b) => a - b);
  const [x0, x1, y0, y1] = [pctl(xs, 0.02), pctl(xs, 0.98), pctl(ys, 0.02), pctl(ys, 0.98)];
  const mx = (x1 - x0) * 0.1 + 1e-9, my = (y1 - y0) * 0.1 + 1e-9;
  const tol = Math.max(x1 - x0, y1 - y0) * 2e-4 || 1e-6;
  const grid = new Set(lines.map(([x, y]) => `${Math.round(x / tol)},${Math.round(y / tol)}`));
  const near = ([x, y]: Pt) => { const i = Math.round(x / tol), j = Math.round(y / tol); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (grid.has(`${i + a},${j + b}`)) return true; return false; };
  const inside = ([x, y]: Pt) => x >= x0 - mx && x <= x1 + mx && y >= y0 - my && y <= y1 + my;
  const score = (it: Item, flip: boolean) => { const k = keyPoints(it, flip); return [k.filter(inside).length, k.filter(near).length] as const; };
  let flipped = 0;
  for (const it of items) {
    if (it.type === 'LINE') continue;
    const [inA, onA] = score(it, false), [inB, onB] = score(it, true);
    if (inB > inA || (inB === inA && onB > onA)) {
      flipped++;
      for (const p of it.p) p[0] = -p[0];
      if (it.type === 'ARC') [it.a0, it.a1] = [180 - it.a1!, 180 - it.a0!];
    }
  }
  return flipped;
}

export function drawDataToDxf(data: { entities?: any[] }): string {
  const items: Item[] = [];
  flatten(data.entities ?? [], '0', items);
  mirrorFix(items);
  const out: (string | number)[] = [0, 'SECTION', 2, 'ENTITIES'];
  for (const e of items) {
    if (e.type === 'LINE') out.push(0, 'LINE', 8, e.layer, 10, e.p[0]![0], 20, e.p[0]![1], 11, e.p[1]![0], 21, e.p[1]![1]);
    else if (e.type === 'POLYLINE') {
      // The service drops the "closed" flag: close when 4+ points and the missing side is horizontal or vertical.
      const a = e.p[0]!, z = e.p[e.p.length - 1]!;
      const closed = e.p.length >= 4 && (Math.abs(a[0] - z[0]) < 1e-6) !== (Math.abs(a[1] - z[1]) < 1e-6);
      out.push(0, 'LWPOLYLINE', 8, e.layer, 70, closed ? 1 : 0, ...e.p.flatMap((p) => [10, p[0], 20, p[1]]));
    } else if (e.type === 'ARC') out.push(0, 'ARC', 8, e.layer, 10, e.p[0]![0], 20, e.p[0]![1], 40, e.r!, 50, e.a0!, 51, e.a1!);
    else out.push(0, 'CIRCLE', 8, e.layer, 10, e.p[0]![0], 20, e.p[0]![1], 40, e.r!);
  }
  out.push(0, 'ENDSEC', 0, 'EOF');
  return out.join('\n');
}
