/** Select mode: drag a wall (moves it parallel to itself) or a corner; insert a corner on a wall. */
import { findLevel, moveVertices, nextId, type Id, type Plan, type Vec2 } from '@holoforge/plan-kernel';

export interface WallHit { room: Id; ids: Id[]; i: number; t: number; len: number }

/** The corner (preferred) or wall within `r` metres of `p`; doors and windows are left to the normal picking. */
export function hitWall(plan: Plan, levelId: Id, p: Vec2, r: number): WallHit | null {
  const level = findLevel(plan, levelId);
  let best: WallHit | null = null, score = r;
  for (const room of level?.rooms ?? []) room.ring.forEach((a, i) => {
    const b = room.ring[(i + 1) % room.ring.length]!, A = plan.vertices[a]!, B = plan.vertices[b]!;
    const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz);
    const t = Math.max(0, Math.min(len, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dz) / len));
    const d = Math.hypot(p[0] - A[0] - (dx * t) / len, p[1] - A[1] - (dz * t) / len);
    if (level!.openings.some((o) => o.room === room.id && o.edge[0] === a && o.edge[1] === b && t > o.offset && t < o.offset + o.width)) return;
    const corner = Math.hypot(p[0] - A[0], p[1] - A[1]);
    if (corner <= r && corner * 0.5 < score) { score = corner * 0.5; best = { room: room.id, ids: [a], i, t: 0, len }; }
    else if (d < score) { score = d; best = { room: room.id, ids: [a, b], i, t, len }; }
  });
  return best;
}

/** New positions: a corner follows the pointer; a wall slides along its normal, in 5 cm steps when snapping. */
export function dragMoves(plan: Plan, hit: WallHit, from: Vec2, to: Vec2, snap: boolean): Map<Id, Vec2> {
  const round = (v: number) => (snap ? Math.round(v / 0.05) * 0.05 : v);
  let dx = to[0] - from[0], dz = to[1] - from[1];
  if (hit.ids.length === 2) {
    const a = plan.vertices[hit.ids[0]!]!, b = plan.vertices[hit.ids[1]!]!;
    const nx = (b[1] - a[1]) / hit.len, nz = -(b[0] - a[0]) / hit.len, k = round(dx * nx + dz * nz);
    dx = nx * k; dz = nz * k;
  } else { dx = round(dx); dz = round(dz); }
  return new Map(hit.ids.map((id) => [id, [plan.vertices[id]![0] + dx, plan.vertices[id]![1] + dz] as Vec2]));
}

export const applyDrag = moveVertices;

export function insertCorner(plan: Plan, levelId: Id, hit: WallHit): boolean {
  const level = findLevel(plan, levelId), room = level?.rooms.find((r) => r.id === hit.room);
  if (!level || !room || hit.ids.length !== 2 || hit.t < 0.1 || hit.t > hit.len - 0.1) return false;
  const [a, b] = hit.ids as [Id, Id], A = plan.vertices[a]!, B = plan.vertices[b]!, id = nextId('v', Object.keys(plan.vertices));
  plan.vertices[id] = [A[0] + ((B[0] - A[0]) * hit.t) / hit.len, A[1] + ((B[1] - A[1]) * hit.t) / hit.len];
  room.ring.splice(hit.i + 1, 0, id);
  level.openings = level.openings.filter((o) => !(o.room === room.id && o.edge[0] === a && o.edge[1] === b));
  return true;
}
