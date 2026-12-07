/**
 * Turns a level into triangles for the 3D view and for GLB export (milestone E3).
 * Pure numbers in, plain arrays out: no three.js here, so it runs in a worker later and is easy to test.
 *
 * 3D axes: plan (x, z) stays (x, z); Y is up. Floors are at y = 0, the slab lies below it,
 * ceilings sit at each room's clear height, walls rise to (level height - slab).
 *
 * Every triangle gets one flat normal, and its corner order is flipped if needed so it faces the way its
 * normal points (three.js draws the counter-clockwise side as the front).
 */
import earcut from 'earcut';
import type { Level, Opening, Plan, Vec2 } from './model';
import { roomRing } from './plan';
import { edgeFrame, wallHeight, type EdgeFrame } from './openings';
import { wallRegion } from './walls';
import { signedArea } from './geometry/polygon';
import { subtractRings } from './geometry/clip';
import { buildStair, stairHoles } from './stairs';

/** `uvs` are in metres on the surface (floors: x, z; walls: along the wall, up), so a material's tile size sets the texture scale. */
export interface MeshData { positions: number[]; normals: number[]; indices: number[]; uvs: number[] }
/**
 * The meshes of a level by name. `floor`, `wall`, `ceiling`, `slab`, `door`, `frame` and `glass` always exist.
 * A surface with a material has its own mesh named `floor@m1`, `ceiling@m2`, `wall@m3` (m1... = ids in `plan.materials`).
 */
export interface LevelMeshes { floor: MeshData; wall: MeshData; ceiling: MeshData; slab: MeshData; door: MeshData; frame: MeshData; glass: MeshData; stairs: MeshData; [key: string]: MeshData }

/** A rectangular hole in a wall face, in that face's own coordinates: u along the edge from its start, y up. */
interface Cut { u0: number; u1: number; y0: number; y1: number }
type V3 = [number, number, number];

class Builder {
  readonly data: MeshData = { positions: [], normals: [], indices: [], uvs: [] };

  /** One triangle with a flat normal; corner order is flipped when it would face away from `n`. */
  tri(a: V3, b: V3, c: V3, n: V3): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    const [p, q, r] = facing >= 0 ? [a, b, c] : [a, c, b];
    const base = this.data.positions.length / 3;
    // texture coordinates in metres: horizontal faces use (x, z); vertical faces use the distance along the face and the height
    const flat = Math.abs(n[1]) > 0.5;
    for (const v of [p, q, r]) {
      this.data.positions.push(v[0], v[1], v[2]); this.data.normals.push(n[0], n[1], n[2]);
      this.data.uvs.push(flat ? v[0] : -v[0] * n[2] + v[2] * n[0], flat ? v[2] : v[1]);
    }
    this.data.indices.push(base, base + 1, base + 2);
  }

  /** A horizontal polygon with holes at height y, facing up (+1) or down (-1). */
  cap(outer: readonly Vec2[], holes: readonly (readonly Vec2[])[], y: number, dir: 1 | -1): void {
    const flat: number[] = [];
    const holeStarts: number[] = [];
    for (const [x, z] of outer) flat.push(x, z);
    for (const hole of holes) { holeStarts.push(flat.length / 2); for (const [x, z] of hole) flat.push(x, z); }
    const t = earcut(flat, holeStarts, 2);
    const at = (i: number): V3 => [flat[2 * i], y, flat[2 * i + 1]];
    for (let i = 0; i < t.length; i += 3) this.tri(at(t[i]), at(t[i + 1]), at(t[i + 2]), [0, dir, 0]);
  }

  /** A flat four-cornered face (two triangles) with the given normal. */
  quad(p0: V3, p1: V3, p2: V3, p3: V3, n: V3): void { this.tri(p0, p1, p2, n); this.tri(p0, p2, p3, n); }

  /**
   * Vertical faces along a ring from y0 to y1. Solid material is always on the LEFT of an outer ring (counter-clockwise)
   * and of a hole (clockwise), so the face looks to the right of the walking direction.
   * `cutsFor` lists the door/window holes that pass through each edge; those parts of the face are left out.
   */
  sides(ring: readonly Vec2[], y0: number, y1: number, cutsFor?: (a: Vec2, b: Vec2) => Cut[], pick?: (a: Vec2, b: Vec2) => Builder): void {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 1e-9) continue;
      const e: Vec2 = [dx / len, dz / len], n: V3 = [e[1], 0, -e[0]];
      const at = (u: number, y: number): V3 => [a[0] + e[0] * u, y, a[1] + e[1] * u];
      const target = pick?.(a, b) ?? this;
      for (const [ua, ub, ya, yb] of facePieces(len, y0, y1, cutsFor?.(a, b) ?? [])) target.quad(at(ua, ya), at(ub, ya), at(ub, yb), at(ua, yb), n);
    }
  }

  /** A box in an opening's own frame: u along the wall, y up, d outward from the room edge. */
  box(f: EdgeFrame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number): void {
    const P = (u: number, y: number, d: number): V3 => [f.a[0] + f.dir[0] * u + f.out[0] * d, y, f.a[1] + f.dir[1] * u + f.out[1] * d];
    const nu: V3 = [f.dir[0], 0, f.dir[1]], nd: V3 = [f.out[0], 0, f.out[1]], neg = (v: V3): V3 => [-v[0], -v[1], -v[2]];
    this.quad(P(u1, y0, d0), P(u1, y0, d1), P(u1, y1, d1), P(u1, y1, d0), nu);
    this.quad(P(u0, y0, d0), P(u0, y0, d1), P(u0, y1, d1), P(u0, y1, d0), neg(nu));
    this.quad(P(u0, y1, d0), P(u1, y1, d0), P(u1, y1, d1), P(u0, y1, d1), [0, 1, 0]);
    this.quad(P(u0, y0, d0), P(u1, y0, d0), P(u1, y0, d1), P(u0, y0, d1), [0, -1, 0]);
    this.quad(P(u0, y0, d1), P(u1, y0, d1), P(u1, y1, d1), P(u0, y1, d1), nd);
    this.quad(P(u0, y0, d0), P(u1, y0, d0), P(u1, y1, d0), P(u0, y1, d0), neg(nd));
  }
}

/**
 * The solid rectangles of a wall face of length `len` from y0 to y1 once the cuts are removed, as [u0, u1, yLow, yHigh].
 * Shared by the meshes (what to draw) and the walk collision (what to bump into), so they can never disagree.
 */
export function facePieces(len: number, y0: number, y1: number, cuts: readonly Cut[]): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const marks = [...new Set([0, len, ...cuts.flatMap((c) => [Math.max(0, c.u0), Math.min(len, c.u1)])])].sort((p, q) => p - q);
  for (let k = 0; k + 1 < marks.length; k++) {
    const ua = marks[k], ub = marks[k + 1];
    if (ub - ua < 1e-9) continue;
    const blocked = cuts.filter((c) => c.u0 <= ua + 1e-9 && c.u1 >= ub - 1e-9).map((c): [number, number] => [Math.max(y0, c.y0), Math.min(y1, c.y1)]).sort((p, q) => p[0] - q[0]);
    let from = y0;
    for (const [lo, hi] of [...blocked, [y1, y1] as [number, number]]) {
      if (lo > from + 1e-9) out.push([ua, ub, from, lo]);
      from = Math.max(from, hi);
    }
  }
  return out;
}

/** If a wall face (edge p-q of the wall region) lies in the plane of an opening and overlaps its span, where the hole is on that face. */
function faceHit(f: EdgeFrame, o: Opening, p: Vec2, q: Vec2, reach: number): { depth: number; u0: number; u1: number } | null {
  const ex = q[0] - p[0], ez = q[1] - p[1], len = Math.hypot(ex, ez);
  if (len < 1e-9) return null;
  const e: Vec2 = [ex / len, ez / len];
  if (Math.abs(e[0] * f.dir[1] - e[1] * f.dir[0]) > 1e-6) return null;
  const depth = (p[0] - f.a[0]) * f.out[0] + (p[1] - f.a[1]) * f.out[1];
  if (depth < -1e-6 || depth > reach + 1e-6) return null;
  const sp = (p[0] - f.a[0]) * f.dir[0] + (p[1] - f.a[1]) * f.dir[1], sq = sp + ex * f.dir[0] + ez * f.dir[1];
  const lo = Math.max(Math.min(sp, sq), o.offset), hi = Math.min(Math.max(sp, sq), o.offset + o.width);
  if (hi - lo < 1e-9) return null;
  return e[0] * f.dir[0] + e[1] * f.dir[1] > 0 ? { depth, u0: lo - sp, u1: hi - sp } : { depth, u0: sp - hi, u1: sp - lo };
}

type Region = ReturnType<typeof wallRegion>;
const regionEdges = (region: Region): [Vec2, Vec2][] => region.flatMap((poly) => [poly.outer, ...poly.holes].flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as [Vec2, Vec2])));
const openingFrames = (plan: Plan, level: Level): { o: Opening; f: EdgeFrame }[] =>
  level.openings.flatMap((o) => { const f = edgeFrame((id) => plan.vertices[id], o.edge); return f ? [{ o, f }] : []; });

/**
 * How deep each opening cuts: the distance from the room's own wall face to the nearest wall face behind it
 * (a neighbouring room's edge when rooms are one wall apart, or the outside face). Falls back to the wall thickness.
 */
export function openingDepths(plan: Plan, level: Level, region: Region = wallRegion(plan, level)): Map<string, number> {
  const edges = regionEdges(region);
  return new Map(openingFrames(plan, level).map(({ o, f }) => {
    const depths = edges.map(([p, q]) => faceHit(f, o, p, q, plan.wallThickness)?.depth ?? 0).filter((d) => d > 1e-3);
    return [o.id, depths.length ? Math.min(...depths) : plan.wallThickness];
  }));
}

export interface WallPiece { a: Vec2; b: Vec2; y0: number; y1: number }

/** Every solid wall face of a level as vertical rectangles (a segment on the plan plus a height range), with doors and windows cut out. */
export function wallPieces(plan: Plan, level: Level): WallPiece[] {
  const frames = openingFrames(plan, level), reach = plan.wallThickness, top = wallHeight(level);
  const cutsFor = (a: Vec2, b: Vec2): Cut[] => frames.flatMap(({ o, f }) => { const hit = faceHit(f, o, a, b, reach); return hit ? [{ u0: hit.u0, u1: hit.u1, y0: o.sill, y1: o.sill + o.height }] : []; });
  const out: WallPiece[] = [];
  for (const [a, b] of regionEdges(wallRegion(plan, level))) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) continue;
    const e: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    for (const [u0, u1, ya, yb] of facePieces(len, 0, top, cutsFor(a, b))) out.push({ a: [a[0] + e[0] * u0, a[1] + e[1] * u0], b: [a[0] + e[0] * u1, a[1] + e[1] * u1], y0: ya, y1: yb });
  }
  return out;
}

const distToSeg = (p: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
};

export function buildLevelMeshes(plan: Plan, level: Level): LevelMeshes {
  const named = new Map<string, Builder>();
  const get = (key: string): Builder => { let b = named.get(key); if (!b) { b = new Builder(); named.set(key, b); } return b; };
  const floor = get('floor'), wall = get('wall'), ceiling = get('ceiling'), slab = get('slab'), door = get('door'), frame = get('frame'), glass = get('glass'), stairsMesh = get('stairs');
  void floor; void ceiling;
  const keyOf = (part: string, material?: string): string => (material && plan.materials?.[material] ? `${part}@${material}` : part);
  const wallTop = wallHeight(level), reach = plan.wallThickness;
  // Stairs open the floor above them and the ceiling below them (where there is less than 2 m of headroom): see stairs.ts.
  const floorHoles = stairHoles(plan, level.id, 'floor'), ceilHoles = stairHoles(plan, level.id, 'ceiling');
  const upper = plan.levels.findIndex((l) => l.id === level.id) > 0;
  const capWithHoles = (b: Builder, ring: Vec2[], holes: Vec2[][], y: number, dir: 1 | -1): void => {
    if (holes.length === 0) { b.cap(ring, [], y, dir); return; }
    for (const p of subtractRings(ring, holes)) b.cap(p.outer, p.holes, y, dir);
  };
  for (const room of level.rooms) {
    const ring = roomRing(plan, room);
    if (!ring || signedArea(ring) <= 0) continue;
    capWithHoles(get(keyOf('floor', room.finish?.floor)), ring, floorHoles, 0, 1);
    capWithHoles(get(keyOf('ceiling', room.finish?.ceiling)), ring, ceilHoles, room.height, -1);
    if (upper) capWithHoles(slab, ring, floorHoles, -level.slab, -1); // the floor's thickness, so the opening has an edge you can see
  }
  for (const hole of floorHoles) slab.sides([...hole].reverse(), -level.slab, 0);
  for (const stair of level.stairs) {
    const m = buildStair(plan, stair);
    if (!m) continue;
    for (const b of m.boxes) { const top = b.top - m.low; stairsMesh.cap(b.poly, [], top, 1); stairsMesh.sides(b.poly, 0, top); }
  }
  const roomEdges = level.rooms.flatMap((r) => { const ring = roomRing(plan, r); return ring ? ring.map((a, i) => ({ r, a, b: ring[(i + 1) % ring.length] })) : []; });
  /** The inner face of a room's wall belongs to that room (so it can have its own finish); the rest is the outside. */
  const innerKey = (a: Vec2, b: Vec2): Builder => {
    const m: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const hit = roomEdges.find((e) => distToSeg(m, e.a, e.b) < 1e-4);
    return get(keyOf('wall', hit?.r.finish?.wall));
  };
  const outerKey = (): Builder => get(keyOf('wall', plan.exteriorWall));
  const region = wallRegion(plan, level);
  const frames = openingFrames(plan, level);
  const far = openingDepths(plan, level, region);
  const cutsFor = (a: Vec2, b: Vec2): Cut[] => frames.flatMap(({ o, f }) => {
    const hit = faceHit(f, o, a, b, reach);
    return hit ? [{ u0: hit.u0, u1: hit.u1, y0: o.sill, y1: o.sill + o.height }] : [];
  });
  for (const poly of region) {
    wall.cap(poly.outer, poly.holes, wallTop, 1);
    wall.sides(poly.outer, 0, wallTop, cutsFor, outerKey);
    for (const ring of poly.holes) wall.sides(ring, 0, wallTop, cutsFor, innerKey);
    slab.cap(poly.outer, [], -level.slab, -1);
    slab.sides(poly.outer, -level.slab, 0);
  }
  for (const { o, f } of frames) {
    const depth = far.get(o.id) ?? reach, u0 = o.offset, u1 = o.offset + o.width, y0 = o.sill, y1 = o.sill + o.height;
    const P = (u: number, y: number, d: number): V3 => [f.a[0] + f.dir[0] * u + f.out[0] * d, y, f.a[1] + f.dir[1] * u + f.out[1] * d];
    const nu: V3 = [f.dir[0], 0, f.dir[1]];
    // the tunnel through the wall: two jambs, the head above and (for raised openings) the sill below
    wall.quad(P(u0, y0, 0), P(u0, y0, depth), P(u0, y1, depth), P(u0, y1, 0), nu);
    wall.quad(P(u1, y0, 0), P(u1, y0, depth), P(u1, y1, depth), P(u1, y1, 0), [-nu[0], 0, -nu[2]]);
    wall.quad(P(u0, y1, 0), P(u1, y1, 0), P(u1, y1, depth), P(u0, y1, depth), [0, -1, 0]);
    if (y0 > 1e-6) wall.quad(P(u0, y0, 0), P(u1, y0, 0), P(u1, y0, depth), P(u0, y0, depth), [0, 1, 0]);
    const mid = depth / 2;
    if (o.type === 'door') {
      const half = Math.min(o.leafThickness, depth) / 2;
      door.box(f, u0 + 0.005, u1 - 0.005, y0 + 0.01, y1 - 0.005, mid - half, mid + half);
    } else {
      const bar = 0.05, half = Math.min(depth, 0.1) / 2;
      frame.box(f, u0, u0 + bar, y0, y1, mid - half, mid + half);
      frame.box(f, u1 - bar, u1, y0, y1, mid - half, mid + half);
      frame.box(f, u0 + bar, u1 - bar, y0, y0 + bar, mid - half, mid + half);
      frame.box(f, u0 + bar, u1 - bar, y1 - bar, y1, mid - half, mid + half);
      glass.box(f, u0 + bar, u1 - bar, y0 + bar, y1 - bar, mid - 0.005, mid + 0.005);
    }
  }
  return Object.fromEntries([...named].map(([k, b]) => [k, b.data])) as LevelMeshes;
}

/** Total area of a mesh's triangles (m²): a cheap way to check a mesh against known geometry. */
export function meshArea(m: MeshData): number {
  let sum = 0;
  const p = m.positions;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, c = m.indices[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return sum;
}
