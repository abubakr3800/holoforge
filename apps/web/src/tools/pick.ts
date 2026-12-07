/** Finding rooms under a point, and choosing which side of a target a room belongs on. Pure helpers. */
import { bbox, findLevel, pointInPolygon, roomRing, type BBox, type Id, type Plan, type Room } from '@holoforge/plan-kernel';

/** The topmost room (last drawn) containing the point on the given level. */
export function roomAt(plan: Plan, levelId: Id, x: number, z: number): Room | undefined {
  const rooms = findLevel(plan, levelId)?.rooms ?? [];
  for (let i = rooms.length - 1; i >= 0; i--) {
    const ring = roomRing(plan, rooms[i]);
    if (ring && pointInPolygon([x, z], ring)) return rooms[i];
  }
  return undefined;
}

/**
 * Which side of `target` the room `src` is nearest to. Compares the centre offset to the size of both boxes
 * on each axis, so a wide room beside a narrow one still picks left/right when it is mostly to the side.
 */
export function sideOf(src: BBox, target: BBox): 'left' | 'right' | 'top' | 'bottom' {
  const dx = (src.minX + src.maxX) / 2 - (target.minX + target.maxX) / 2;
  const dz = (src.minZ + src.maxZ) / 2 - (target.minZ + target.maxZ) / 2;
  const rx = Math.abs(dx) / ((src.maxX - src.minX + target.maxX - target.minX) / 2);
  const rz = Math.abs(dz) / ((src.maxZ - src.minZ + target.maxZ - target.minZ) / 2);
  return rx >= rz ? (dx >= 0 ? 'right' : 'left') : (dz >= 0 ? 'bottom' : 'top');
}

export const boxOfRoom = (plan: Plan, room: Room): BBox | null => { const r = roomRing(plan, room); return r ? bbox(r) : null; };
