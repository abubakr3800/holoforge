/**
 * Editing rooms that already exist (milestone E1, Step 3): resize, move a corner, delete.
 * Rule shared by all of them: compute the new coordinates first, check every room that uses the
 * changed vertices, and write to the plan only if all checks pass. A refused edit changes nothing.
 */
import { MERGE_TOLERANCE, type Id, type Plan, type Room, type Vec2 } from './model';
import { bbox } from './geometry/polygon';
import { snapMm } from './geometry/units';
import { findRoomLevel, roomRing } from './plan';
import { validatePoints, validateRoom, type Issue } from './rooms';
import { openingIssuesWith } from './openings';

export type EditResult = { ok: true; warnings: Issue[] } | { ok: false; issues: Issue[] };
const fail = (code: Issue['code'], message: string, params?: Issue['params']): EditResult => ({ ok: false, issues: [{ code, severity: 'error', message, params }] });

/** Every room (on any level) whose ring uses one of these vertices. */
function roomsUsing(plan: Plan, ids: ReadonlySet<Id>): Room[] {
  return plan.levels.flatMap((l) => l.rooms.filter((r) => r.ring.some((v) => ids.has(v))));
}

/**
 * Moves vertices to new positions if every affected room stays valid (INV1-INV3) and no moved vertex
 * lands within 1 cm of a different vertex (it would have to merge). Overlap becomes a warning (INV5).
 */
export function moveVertices(plan: Plan, moves: ReadonlyMap<Id, Vec2>): EditResult {
  const next = new Map<Id, Vec2>();
  for (const [id, [x, z]] of moves) {
    if (!plan.vertices[id]) return fail('vertex.notFound', `No vertex ${id}.`, { vertex: id });
    next.set(id, [snapMm(x), snapMm(z)]);
  }
  const at = (id: Id): Vec2 => next.get(id) ?? plan.vertices[id];
  for (const [id, p] of next) {
    for (const [other, q] of Object.entries(plan.vertices)) {
      if (other !== id && !next.has(other) && (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 <= MERGE_TOLERANCE ** 2) return fail('vertex.tooClose', `Vertex ${id} would land on ${other}.`, { vertex: id, other });
    }
  }
  for (const room of roomsUsing(plan, new Set(next.keys()))) {
    const issues = validatePoints(room.ring.map(at));
    if (issues.length) return { ok: false, issues };
  }
  const openingIssues = openingIssuesWith(plan, new Set(roomsUsing(plan, new Set(next.keys())).map((r) => r.id)), (id) => at(id));
  if (openingIssues.length) return { ok: false, issues: openingIssues };
  for (const [id, p] of next) plan.vertices[id] = p;
  const warnings: Issue[] = [];
  for (const room of roomsUsing(plan, new Set(next.keys()))) warnings.push(...validateRoom(plan, room.id).filter((i) => i.severity === 'warning'));
  return { ok: true, warnings };
}

export const moveVertex = (plan: Plan, id: Id, x: number, z: number): EditResult => moveVertices(plan, new Map([[id, [x, z]]]));

/** Width and depth of a room that is an axis-aligned rectangle, with its top-left corner; otherwise null. */
export function rectOf(plan: Plan, room: Room): { x: number; z: number; width: number; depth: number } | null {
  const ring = roomRing(plan, room);
  if (!ring || ring.length !== 4) return null;
  const b = bbox(ring);
  const corners = [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]];
  const ok = corners.every(([cx, cz]) => ring.some(([x, z]) => Math.abs(x - cx) < 1e-6 && Math.abs(z - cz) < 1e-6));
  return ok ? { x: b.minX, z: b.minZ, width: b.maxX - b.minX, depth: b.maxZ - b.minZ } : null;
}

/** Sets the width and depth of a rectangular room, keeping its top-left corner where it is. */
export function setRoomSize(plan: Plan, roomId: Id, width: number, depth: number): EditResult {
  const level = findRoomLevel(plan, roomId);
  const room = level?.rooms.find((r) => r.id === roomId);
  if (!room) return fail('room.notFound', `No room ${roomId}.`, { room: roomId });
  if (!(width > 0) || !(depth > 0)) return fail('room.badSize', 'Width and depth must be greater than 0.', { width, depth });
  const rect = rectOf(plan, room);
  if (!rect) return fail('room.notRectangle', 'Only rectangular rooms have a width and depth. Edit the corners instead.');
  const moves = new Map<Id, Vec2>();
  room.ring.forEach((id) => {
    const [x, z] = plan.vertices[id];
    moves.set(id, [Math.abs(x - rect.x) < 1e-6 ? rect.x : rect.x + width, Math.abs(z - rect.z) < 1e-6 ? rect.z : rect.z + depth]);
  });
  return moveVertices(plan, moves);
}

/** Deletes a room and every vertex that no other room uses any more. */
export function removeRoom(plan: Plan, roomId: Id): EditResult {
  const level = findRoomLevel(plan, roomId);
  const room = level?.rooms.find((r) => r.id === roomId);
  if (!level || !room) return fail('room.notFound', `No room ${roomId}.`, { room: roomId });
  level.rooms = level.rooms.filter((r) => r.id !== roomId);
  level.openings = level.openings.filter((o) => o.room !== roomId);
  const used = new Set(plan.levels.flatMap((l) => l.rooms.flatMap((r) => r.ring)));
  for (const id of room.ring) if (!used.has(id)) delete plan.vertices[id];
  return { ok: true, warnings: [] };
}
