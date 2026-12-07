/**
 * Basic polygon maths on rings of [x, z] points (no ids, no plan: just numbers).
 * Every function is O(n) unless stated, allocates little, and is covered by test/polygon.test.ts.
 */
import type { Vec2 } from '../model';

export interface BBox { minX: number; minZ: number; maxX: number; maxZ: number }

/** Cross product of (b - a) and (c - a): > 0 left turn, < 0 right turn, 0 collinear. */
export function cross(a: Vec2, b: Vec2, c: Vec2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/**
 * Shoelace formula: A = 1/2 * sum(x_i * z_(i+1) - x_(i+1) * z_i).
 * Positive = counter-clockwise, negative = clockwise, magnitude = area in m².
 * Coordinates are taken relative to the first point so a room placed far from the origin
 * does not lose precision to cancellation.
 */
export function signedArea(ring: readonly Vec2[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  const [x0, z0] = ring[0];
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    sum += (a[0] - x0) * (b[1] - z0) - (b[0] - x0) * (a[1] - z0);
  }
  return sum / 2;
}

/** Returns the ring counter-clockwise: the same array if it already is, otherwise a reversed copy. */
export function ensureCCW(ring: readonly Vec2[]): Vec2[] {
  return signedArea(ring) < 0 ? [...ring].reverse() : [...ring];
}

/** True when point p lies on segment a-b (collinear and inside its bounding box). */
function onSegment(a: Vec2, b: Vec2, p: Vec2): boolean {
  return cross(a, b, p) === 0 &&
    p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
}

/** True when segments p1-p2 and p3-p4 share at least one point (touching counts). */
export function segmentsIntersect(p1: Vec2, p2: Vec2, p3: Vec2, p4: Vec2): boolean {
  const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2);
  const d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return onSegment(p3, p4, p1) || onSegment(p3, p4, p2) || onSegment(p1, p2, p3) || onSegment(p1, p2, p4);
}

/**
 * True when the ring does not cross or touch itself. O(n²): fine because rooms have few corners.
 * Neighbouring edges may only share their common corner (a fold-back is rejected); every other
 * pair of edges must not meet at all.
 */
export function isSimple(ring: readonly Vec2[]): boolean {
  const n = ring.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      const c = ring[j], d = ring[(j + 1) % n];
      const neighbours = j === i + 1 || (i === 0 && j === n - 1);
      if (neighbours) {
        const [shared, far1, far2] = j === i + 1 ? [b, a, d] : [a, b, c];
        if (cross(far1, shared, far2) === 0 && (shared[0] - far1[0]) * (far2[0] - shared[0]) + (shared[1] - far1[1]) * (far2[1] - shared[1]) < 0) return false;
      } else if (segmentsIntersect(a, b, c, d)) return false;
    }
  }
  return true;
}

/** Ray casting: counts how many edges a ray going +x from p crosses; odd = inside. Boundary counts as inside. */
export function pointInPolygon(p: Vec2, ring: readonly Vec2[]): boolean {
  const n = ring.length;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = ring[i], b = ring[j];
    if (onSegment(a, b, p)) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function bbox(ring: readonly Vec2[]): BBox {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

/** True when two boxes share any area or edge. Used to skip expensive checks early. */
export function bboxesOverlap(a: BBox, b: BBox): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minZ <= b.maxZ && b.minZ <= a.maxZ;
}

/** Area-weighted centre of a ring. Falls back to the average of the corners for a zero-area ring. */
export function centroid(ring: readonly Vec2[]): Vec2 {
  const n = ring.length;
  const area = signedArea(ring);
  if (n === 0) return [0, 0];
  const [x0, z0] = ring[0];
  if (Math.abs(area) < 1e-12) {
    return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  }
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const f = (a[0] - x0) * (b[1] - z0) - (b[0] - x0) * (a[1] - z0);
    cx += (a[0] + b[0] - 2 * x0) * f;
    cz += (a[1] + b[1] - 2 * z0) * f;
  }
  return [x0 + cx / (6 * area), z0 + cz / (6 * area)];
}
