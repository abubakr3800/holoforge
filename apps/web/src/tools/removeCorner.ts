/** Removes the corner nearest to a point (within `radius` m) from every room on the level that uses it. */
import { findLevel, validatePoints, type Id, type Plan, type Vec2 } from '@holoforge/plan-kernel';

export function removeCorner(plan: Plan, levelId: Id, at: Vec2, radius: number): 'removed' | 'none' | 'refused' {
  const level = findLevel(plan, levelId);
  let id: Id | undefined, best = radius;
  for (const room of level?.rooms ?? []) for (const v of room.ring) {
    const p = plan.vertices[v]!, d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d <= best) { best = d; id = v; }
  }
  if (!level || !id) return 'none';
  const rooms = level.rooms.filter((r) => r.ring.includes(id));
  if (rooms.some((r) => validatePoints(r.ring.filter((v) => v !== id).map((v) => plan.vertices[v]!)).length)) return 'refused';
  for (const r of rooms) r.ring = r.ring.filter((v) => v !== id);
  level.openings = level.openings.filter((o) => !o.edge.includes(id)); // doors on the two removed walls
  if (!plan.levels.some((l) => l.rooms.some((r) => r.ring.includes(id)))) delete plan.vertices[id];
  return 'removed';
}
