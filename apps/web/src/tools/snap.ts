/**
 * Snapping for the room tools. Pure maths so it can be tested without a browser.
 * Order of preference: an existing corner within 10 px, then the grid. With `constrain` (Shift held)
 * the direction from the previous point is first locked to the nearest 45 degrees.
 */
import type { Vec2 } from '@holoforge/plan-kernel';

export interface SnapOptions {
  vertices: readonly Vec2[];
  /** Pixels per metre. */
  scale: number;
  /** Grid step in metres. */
  step: number;
  enabled: boolean;
  from?: Vec2;
  constrain?: boolean;
}
export interface Snapped { x: number; z: number; kind: 'vertex' | 'grid' | 'free' }

const VERTEX_RADIUS_PX = 10;
const round = (v: number, step: number) => Math.round(v / step) * step;
const clean = (v: number) => Math.round(v * 1000) / 1000 + 0;

export function snapPoint(raw: Vec2, o: SnapOptions): Snapped {
  let [x, z] = raw;
  if (o.constrain && o.from) {
    const dx = x - o.from[0], dz = z - o.from[1], len = Math.hypot(dx, dz);
    const ang = Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const L = o.enabled ? round(len, o.step) : len;
    x = o.from[0] + Math.cos(ang) * L; z = o.from[1] + Math.sin(ang) * L;
    return { x: clean(x), z: clean(z), kind: o.enabled ? 'grid' : 'free' };
  }
  if (o.enabled) {
    const radius = VERTEX_RADIUS_PX / o.scale;
    let best: Vec2 | undefined, bestD = radius * radius;
    for (const v of o.vertices) { const d = (v[0] - x) ** 2 + (v[1] - z) ** 2; if (d <= bestD) { bestD = d; best = v; } }
    if (best) return { x: best[0], z: best[1], kind: 'vertex' };
    return { x: clean(round(x, o.step)), z: clean(round(z, o.step)), kind: 'grid' };
  }
  return { x: clean(x), z: clean(z), kind: 'free' };
}
