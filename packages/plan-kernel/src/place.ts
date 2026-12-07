/**
 * Placing rooms (milestone E2): move, attach with an exact gap, divide.
 *
 * Moving never drags a neighbour along by accident: a corner shared with another room is copied first,
 * so only this room moves. Attach is a constraint stored on the room; `resolveAttachments` re-applies
 * every constraint (so changing wall thickness, or moving a target room, moves the rooms attached to it).
 * Like edit.ts, every function writes to the plan only if its checks pass.
 */
import { type Id, type Level, type LName, type Plan, type Room, type Vec2, type Attach } from './model';
import { bbox, type BBox } from './geometry/polygon';
import { clipToBox } from './geometry/clip';
import { snapMm } from './geometry/units';
import { findLevel, findRoomLevel, nextId, roomRing } from './plan';
import { type EditResult } from './edit';
import { createRoom, validateRoom, type Issue } from './rooms';
import { VertexIndex } from './graph';

const fail = (code: Issue['code'], message: string, params?: Issue['params']): EditResult => ({ ok: false, issues: [{ code, severity: 'error', message, params }] });
const roomOf = (plan: Plan, id: Id): { level: Level; room: Room } | null => {
  const level = findRoomLevel(plan, id);
  const room = level?.rooms.find((r) => r.id === id);
  return level && room ? { level, room } : null;
};
const overlapWarnings = (plan: Plan, id: Id): Issue[] => validateRoom(plan, id).filter((i) => i.severity === 'warning');

/** Gives this room its own copy of every corner it shares with another room, so moving it leaves the other alone. */
function unshareVertices(plan: Plan, room: Room): void {
  const renamed = new Map<Id, Id>();
  const used = new Map<Id, number>();
  for (const l of plan.levels) for (const r of l.rooms) if (r !== room) for (const v of r.ring) used.set(v, (used.get(v) ?? 0) + 1);
  room.ring = room.ring.map((v) => {
    if (!used.has(v)) return v;
    const id = nextId('v', Object.keys(plan.vertices));
    plan.vertices[id] = [...plan.vertices[v]] as unknown as Vec2;
    renamed.set(v, id);
    return id;
  });
  if (renamed.size === 0) return;
  for (const l of plan.levels) for (const o of l.openings) if (o.room === room.id) o.edge = [renamed.get(o.edge[0]) ?? o.edge[0], renamed.get(o.edge[1]) ?? o.edge[1]];
}

/** Moves one room by (dx, dz) metres. Rigid, so it cannot make the outline invalid; overlap is only a warning. */
export function translateRoom(plan: Plan, roomId: Id, dx: number, dz: number): EditResult {
  const found = roomOf(plan, roomId);
  if (!found) return fail('room.notFound', `No room ${roomId}.`, { room: roomId });
  if (dx === 0 && dz === 0) return { ok: true, warnings: [] };
  unshareVertices(plan, found.room);
  for (const v of found.room.ring) { const [x, z] = plan.vertices[v]; plan.vertices[v] = [snapMm(x + dx), snapMm(z + dz)]; }
  return { ok: true, warnings: overlapWarnings(plan, roomId) };
}

// ---- attach -------------------------------------------------------------------------------------

const gapOf = (plan: Plan, a: Attach): number => (a.gap === 'wall' ? plan.wallThickness : a.gap);

/** Where the room's bounding box must be so that it sits against `box` the way `a` says. Returns the new min corner. */
function attachedCorner(plan: Plan, own: BBox, box: BBox, a: Attach): Vec2 {
  const g = gapOf(plan, a), w = own.maxX - own.minX, d = own.maxZ - own.minZ;
  const along = (ownLen: number, t0: number, t1: number): number =>
    (a.align === 'start' ? t0 : a.align === 'end' ? t1 - ownLen : (t0 + t1) / 2 - ownLen / 2) + a.offset;
  if (a.side === 'right') return [box.maxX + g, along(d, box.minZ, box.maxZ)];
  if (a.side === 'left') return [box.minX - g - w, along(d, box.minZ, box.maxZ)];
  if (a.side === 'bottom') return [along(w, box.minX, box.maxX), box.maxZ + g];
  return [along(w, box.minX, box.maxX), box.minZ - g - d];
}

/** True if attaching `roomId` to `targetId` would make a loop (A to B to A). */
function wouldLoop(level: Level, roomId: Id, targetId: Id): boolean {
  for (let cur: Id | undefined = targetId, hops = 0; cur && hops <= level.rooms.length; hops++) {
    if (cur === roomId) return true;
    cur = level.rooms.find((r) => r.id === cur)?.attach?.room;
  }
  return false;
}

/** Re-applies every attach constraint on a level, targets first, so chains of attached rooms settle in one pass. */
export function resolveAttachments(plan: Plan, levelId: Id): Issue[] {
  const level = findLevel(plan, levelId);
  if (!level) return [];
  const depth = (r: Room): number => { let n = 0; for (let c: Room | undefined = r; c?.attach && n <= level.rooms.length; n++) c = level.rooms.find((x) => x.id === c!.attach!.room); return n; };
  const warnings: Issue[] = [];
  for (const room of [...level.rooms].filter((r) => r.attach).sort((a, b) => depth(a) - depth(b))) {
    const target = level.rooms.find((r) => r.id === room.attach!.room);
    const ring = roomRing(plan, room), tring = target && roomRing(plan, target);
    if (!ring || !tring) continue;
    const own = bbox(ring), [nx, nz] = attachedCorner(plan, own, bbox(tring), room.attach!);
    const r = translateRoom(plan, room.id, nx - own.minX, nz - own.minZ);
    if (r.ok) warnings.push(...r.warnings);
  }
  return warnings;
}

export type AttachInput = Partial<Omit<Attach, 'room'>> & { room: Id };

/** Attaches a room to another (or changes an existing attachment) and moves it into place. */
export function setAttach(plan: Plan, roomId: Id, input: AttachInput): EditResult {
  const found = roomOf(plan, roomId);
  if (!found) return fail('room.notFound', `No room ${roomId}.`, { room: roomId });
  const target = found.level.rooms.find((r) => r.id === input.room);
  if (!target) return fail('room.notFound', `No room ${input.room}.`, { room: input.room });
  if (input.room === roomId || wouldLoop(found.level, roomId, input.room)) return fail('room.attachLoop', 'A room cannot be attached to itself, directly or through other rooms.');
  const prev = found.room.attach;
  found.room.attach = { side: 'right', align: 'start', offset: 0, gap: 'wall', ...prev, ...input };
  return { ok: true, warnings: resolveAttachments(plan, found.level.id) };
}

/** Removes the attachment; the room stays where it is. */
export function detachRoom(plan: Plan, roomId: Id): EditResult {
  const found = roomOf(plan, roomId);
  if (!found) return fail('room.notFound', `No room ${roomId}.`, { room: roomId });
  found.room.attach = null;
  return { ok: true, warnings: [] };
}

/** Moves rooms by hand. A moved room that was attached becomes free (its constraint would pull it straight back); rooms attached to it follow. */
export function moveRooms(plan: Plan, ids: readonly Id[], dx: number, dz: number): EditResult {
  const warnings: Issue[] = [];
  const levels = new Set<Id>();
  for (const id of ids) {
    const found = roomOf(plan, id);
    if (!found) return fail('room.notFound', `No room ${id}.`, { room: id });
    if (found.room.attach && !ids.includes(found.room.attach.room)) found.room.attach = null;
    const r = translateRoom(plan, id, dx, dz);
    if (r.ok) warnings.push(...r.warnings);
    levels.add(found.level.id);
  }
  for (const l of levels) warnings.push(...resolveAttachments(plan, l));
  return { ok: true, warnings };
}

/** Sets the wall thickness and moves every room whose attach gap follows it. */
export function setWallThickness(plan: Plan, metres: number): EditResult {
  if (!(metres > 0)) return fail('room.badSize', 'Wall thickness must be greater than 0.', { width: metres, depth: metres });
  plan.wallThickness = snapMm(metres);
  return { ok: true, warnings: plan.levels.flatMap((l) => resolveAttachments(plan, l.id)) };
}

// ---- divide -------------------------------------------------------------------------------------

export interface DivideResult { ok: true; rooms: Id[]; warnings: Issue[] }

/**
 * Splits a room with a straight wall. `axis: 'x'` cuts along the line x = at (a vertical line on the plan),
 * `'z'` along z = at. One wall thickness is removed around the line, so the two new rooms are exactly one wall apart.
 * A concave room can produce more than two pieces; every piece becomes a room.
 */
export function divideRoom(plan: Plan, index: VertexIndex, roomId: Id, axis: 'x' | 'z', at: number): DivideResult | Extract<EditResult, { ok: false }> {
  const found = roomOf(plan, roomId);
  if (!found) return fail('room.notFound', `No room ${roomId}.`, { room: roomId }) as Extract<EditResult, { ok: false }>;
  const ring = roomRing(plan, found.room);
  if (!ring) return fail('ring.missingVertex', 'The room refers to a vertex that does not exist.') as Extract<EditResult, { ok: false }>;
  const half = plan.wallThickness / 2, b = bbox(ring), big = 1e4;
  const clip = (lo: number, hi: number) => clipToBox(ring, axis === 'x'
    ? { minX: lo, maxX: hi, minZ: b.minZ - 1, maxZ: b.maxZ + 1 }
    : { minX: b.minX - 1, maxX: b.maxX + 1, minZ: lo, maxZ: hi });
  const before = clip(-big, at - half), after = clip(at + half, big);
  if (before.length === 0 || after.length === 0) return fail('room.divideMiss', 'The line must cut through the room, leaving a piece on each side.') as Extract<EditResult, { ok: false }>;
  const solid = [...before, ...after];
  const { level, room } = found;
  const name: LName = room.name;
  const pending = solid.map((p, i) => ({ points: p.outer, name: { en: `${name.en ?? room.id} ${i + 1}`, ar: `${name.ar ?? room.id} ${i + 1}` } }));
  // Remove the original first so the pieces do not count as overlapping it, then create the pieces.
  level.rooms = level.rooms.filter((r) => r.id !== roomId);
  const dropped = level.openings.filter((o) => o.room === roomId);
  level.openings = level.openings.filter((o) => o.room !== roomId);
  const used = new Set(plan.levels.flatMap((l) => l.rooms.flatMap((r) => r.ring)));
  const old = room.ring.filter((v) => !used.has(v));
  const created: Id[] = [], warnings: Issue[] = [];
  for (const p of pending) {
    const r = createRoom(plan, index, level.id, { ...p, height: room.height });
    if (r.ok) { created.push(r.room.id); warnings.push(...r.warnings); }
  }
  const nowUsed = new Set(plan.levels.flatMap((l) => l.rooms.flatMap((r) => r.ring)));
  for (const v of old) if (!nowUsed.has(v)) delete plan.vertices[v];
  if (dropped.length) warnings.push({ code: 'opening.dropped', severity: 'warning', message: `${dropped.length} door/window openings on the divided room were removed.`, params: { count: dropped.length } });
  return { ok: true, rooms: created, warnings };
}
