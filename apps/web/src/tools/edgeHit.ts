/** Finding the wall (room edge) nearest to a point: where a door or window would go. Pure, tested. */
import { findLevel, roomRing, type Id, type Plan, type Vec2 } from '@holoforge/plan-kernel';

export interface EdgeHit { room: Id; edge: number; a: Vec2; b: Vec2; length: number; /** distance from corner a to the closest point */ u: number; distance: number }

export function nearestEdge(plan: Plan, levelId: Id, x: number, z: number, maxDistance: number): EdgeHit | null {
  let best: EdgeHit | null = null;
  for (const room of findLevel(plan, levelId)?.rooms ?? []) {
    const ring = roomRing(plan, room);
    if (!ring) continue;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      if (length < 1e-9) return;
      const u = Math.min(length, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / length));
      const distance = Math.hypot(x - (a[0] + (dx / length) * u), z - (a[1] + (dz / length) * u));
      if (distance <= maxDistance && (!best || distance < best.distance)) best = { room: room.id, edge: i, a, b, length, u, distance };
    });
  }
  return best;
}
