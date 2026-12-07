/**
 * Thin wrapper over the Clipper2 polygon clipper. Clipper works on integers, so we scale metres
 * to millimetres (x1000) going in and back to metres coming out: no floating-point drift.
 * Only the operations the kernel needs are exposed; more are added with the milestone that uses them.
 */
import { Clipper, FillRule, type Path64, type Paths64 } from 'clipper2-js';
import type { Vec2 } from '../model';
import { cross, ensureCCW, pointInPolygon, signedArea } from './polygon';

const SCALE = 1000;

function toPath(ring: readonly Vec2[]): Path64 {
  return Clipper.makePath(ring.flatMap(([x, z]) => [Math.round(x * SCALE), Math.round(z * SCALE)]));
}

/** Area (m²) shared by two counter-clockwise rings. Outer pieces count +, holes count -. */
export function intersectionArea(a: readonly Vec2[], b: readonly Vec2[]): number {
  const pieces = Clipper.Intersect([toPath(a)], [toPath(b)], FillRule.NonZero);
  let total = 0;
  for (const path of pieces) total += signedArea(path.map((p) => [p.x / SCALE, p.y / SCALE] as Vec2));
  return total;
}

/** A polygon with holes, in metres. `outer` is counter-clockwise; each hole is clockwise. */
export interface PolyWithHoles { outer: Vec2[]; holes: Vec2[][] }

const fromPath = (path: Path64): Vec2[] => path.map((p) => [p.x / SCALE, p.y / SCALE] as Vec2);

/**
 * Splits clipper output into polygons with holes. Clipper returns flat paths: outer outlines have
 * positive area, holes negative. Each hole is given to the smallest outline that contains it.
 */
export function groupRegion(paths: Paths64): PolyWithHoles[] {
  // Clipper leaves repeated points, collinear points and zero-width spikes where shapes touch.
  // Simplifying (tolerance 1 mm units) removes them so the triangulator downstream gets clean rings.
  const rings = Clipper.simplifyPaths(paths, 1, true).map(fromPath).filter((r) => r.length >= 3);
  const polys: PolyWithHoles[] = rings.filter((r) => signedArea(r) > 0).map((outer) => ({ outer, holes: [] }));
  for (const hole of rings.filter((r) => signedArea(r) < 0)) {
    let best: PolyWithHoles | undefined;
    for (const poly of polys) {
      if (pointInPolygon(hole[0], poly.outer) && (!best || signedArea(poly.outer) < signedArea(best.outer))) best = poly;
    }
    best?.holes.push(hole);
  }
  return polys;
}

/**
 * Pieces that, together with the room itself, make up the room grown outward by `t` with square
 * (mitred) corners: one quad per edge, plus a corner patch at every convex corner.
 * Built from plain pieces and merged by the clipper's union, so it never fails on concave rooms
 * (the clipper's own offset routine returned broken shapes in the pinned JS port, see test/walls.test.ts).
 * `ring` must be counter-clockwise, so the outside of every edge is on its right-hand side.
 */
export function growthPieces(ring: readonly Vec2[], t: number): Vec2[][] {
  const n = ring.length, pieces: Vec2[][] = [];
  const normal = (a: Vec2, b: Vec2): Vec2 => { const len = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / len, -(b[0] - a[0]) / len]; };
  for (let i = 0; i < n; i++) {
    const prev = ring[(i + n - 1) % n], a = ring[i], b = ring[(i + 1) % n];
    const n2 = normal(a, b), n1 = normal(prev, a);
    pieces.push(ensureCCW([a, b, [b[0] + n2[0] * t, b[1] + n2[1] * t], [a[0] + n2[0] * t, a[1] + n2[1] * t]]));
    if (cross(prev, a, b) > 0) {
      const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
      const corner: Vec2[] = [a, [a[0] + n1[0] * t, a[1] + n1[1] * t]];
      if (k > 0.1) corner.push([a[0] + ((n1[0] + n2[0]) * t) / k, a[1] + ((n1[1] + n2[1]) * t) / k]);
      corner.push([a[0] + n2[0] * t, a[1] + n2[1] * t]);
      pieces.push(ensureCCW(corner));
    }
  }
  return pieces;
}

/**
 * Wall band of a set of rooms: (every room grown outward by `thickness`, merged) minus the rooms.
 * Corners, T-junctions and a wall shared by two rooms come out right with no special cases.
 */
export function wallBand(rooms: readonly (readonly Vec2[])[], thickness: number): PolyWithHoles[] {
  if (rooms.length === 0 || !(thickness > 0)) return [];
  const inner: Paths64 = rooms.map((r) => toPath(ensureCCW(r)));
  const grown: Paths64 = [...inner, ...rooms.flatMap((r) => growthPieces(ensureCCW(r), thickness).map(toPath))];
  const merged = Clipper.Union(grown, undefined, FillRule.NonZero);
  return groupRegion(Clipper.Difference(merged, Clipper.Union(inner, undefined, FillRule.NonZero), FillRule.NonZero));
}

/** Total area (m²) of polygons with holes. */
export function regionArea(region: readonly PolyWithHoles[]): number {
  return region.reduce((s, p) => s + signedArea(p.outer) + p.holes.reduce((h, r) => h + signedArea(r), 0), 0);
}

/** The part of a ring inside an axis-aligned box (metres). May be several pieces when the room is concave. */
export function clipToBox(ring: readonly Vec2[], box: { minX: number; minZ: number; maxX: number; maxZ: number }): PolyWithHoles[] {
  const rect = toPath([[box.minX, box.minZ], [box.maxX, box.minZ], [box.maxX, box.maxZ], [box.minX, box.maxZ]]);
  return groupRegion(Clipper.Intersect([toPath(ensureCCW(ring))], [rect], FillRule.NonZero));
}

/** The union of several rings, as polygons with holes (used to merge the stair-hole pieces into one clean opening). */
export function unionRings(rings: readonly (readonly Vec2[])[]): PolyWithHoles[] {
  if (rings.length === 0) return [];
  return groupRegion(Clipper.Union(rings.map((r) => toPath(ensureCCW(r))), undefined, FillRule.NonZero));
}

/** A ring with some openings cut out of it: the pieces that remain (usually one), each with its own holes. */
export function subtractRings(ring: readonly Vec2[], cuts: readonly (readonly Vec2[])[]): PolyWithHoles[] {
  if (cuts.length === 0) return [{ outer: ensureCCW(ring).slice(), holes: [] }];
  const subject = [toPath(ensureCCW(ring))];
  const clip = Clipper.Union(cuts.map((r) => toPath(ensureCCW(r))), undefined, FillRule.NonZero);
  return groupRegion(Clipper.Difference(subject, clip, FillRule.NonZero));
}
