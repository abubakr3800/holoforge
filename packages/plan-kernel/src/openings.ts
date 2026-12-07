/**
 * Doors and windows (milestone E5, part 1): placing, checking (INV4) and editing openings.
 *
 * An opening belongs to one room edge and is measured along it: `offset` from the first corner, `width` along the edge,
 * `sill` and `height` upward. The wall is cut from the room's edge outward through the whole wall (mesh.ts finds the far side).
 */
import type { Id, Level, Opening, Plan, Vec2 } from './model';
import { edgeKey } from './graph';
import { findRoomLevel, nextId } from './plan';
import type { Issue } from './rooms';

export type OpeningResult = { ok: true; opening: Opening; warnings: Issue[] } | { ok: false; issues: Issue[] };
const bad = (code: Issue['code'], message: string, params?: Issue['params']): OpeningResult => ({ ok: false, issues: [{ code, severity: 'error', message, params }] });

/** Smallest opening and the least wall that must remain above it, in metres. */
export const MIN_OPENING = 0.2;
export const MIN_LINTEL = 0.05;
export const MIN_GAP_BETWEEN = 0.05;

export const DEFAULTS = {
  door: { width: 0.9, height: 2.1, sill: 0 },
  'window': { width: 1.2, height: 1.2, sill: 0.9 },
} as const;

/** Height of the walls on a level: floor-to-floor minus the slab. */
export const wallHeight = (level: Level): number => level.height - level.slab;

export interface EdgeFrame { a: Vec2; dir: Vec2; out: Vec2; len: number }

/** Start point, unit direction, outward unit normal (to the right of the direction, as rings are counter-clockwise) and length of an opening's edge. */
export function edgeFrame(at: (id: Id) => Vec2 | undefined, edge: readonly [Id, Id]): EdgeFrame | null {
  const a = at(edge[0]), b = at(edge[1]);
  if (!a || !b) return null;
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  return len < 1e-9 ? null : { a, dir: [dx / len, dz / len], out: [dz / len, -dx / len], len };
}

/** INV4 for one opening: it fits its edge and the wall, and does not overlap another opening on the same edge. */
export function validateOpening(plan: Plan, level: Level, o: Opening, at: (id: Id) => Vec2 | undefined = (id) => plan.vertices[id]): Issue[] {
  const err = (code: Issue['code'], message: string, params?: Issue['params']): Issue => ({ code, severity: 'error', message, params: { opening: o.id, ...params } });
  const room = level.rooms.find((r) => r.id === o.room);
  const frame = edgeFrame(at, o.edge);
  const i = room ? room.ring.findIndex((v, k) => v === o.edge[0] && room.ring[(k + 1) % room.ring.length] === o.edge[1]) : -1;
  if (!room || !frame || i < 0) return [err('opening.edgeMissing', 'The opening refers to a wall that does not exist.')];
  const issues: Issue[] = [];
  if (!(o.width >= MIN_OPENING) || !(o.height >= MIN_OPENING) || o.sill < 0 || !(o.leafThickness > 0 && o.leafThickness <= 0.5)) issues.push(err('opening.badSize', 'Width and height must be at least 20 cm, the sill cannot be negative.'));
  if (o.offset < -1e-9 || o.offset + o.width > frame.len + 1e-9) issues.push(err('opening.outOfEdge', `The opening must fit inside its wall (${frame.len.toFixed(2)} m long).`, { length: Math.round(frame.len * 1000) / 1000 }));
  if (o.sill + o.height > wallHeight(level) - MIN_LINTEL + 1e-9) issues.push(err('opening.tooTall', 'The opening is too tall for the wall.', { max: Math.round((wallHeight(level) - MIN_LINTEL) * 1000) / 1000 }));
  const key = edgeKey(o.edge[0], o.edge[1]);
  for (const other of level.openings) {
    if (other.id === o.id || other.room !== o.room || edgeKey(other.edge[0], other.edge[1]) !== key) continue;
    if (o.offset < other.offset + other.width + MIN_GAP_BETWEEN - 1e-9 && other.offset < o.offset + o.width + MIN_GAP_BETWEEN - 1e-9) issues.push(err('opening.overlap', `Overlaps ${other.id}.`, { other: other.id }));
  }
  return issues;
}

/** Checks every opening of the given rooms against hypothetical corner positions (used before moving corners). */
export function openingIssuesWith(plan: Plan, roomIds: ReadonlySet<Id>, at: (id: Id) => Vec2 | undefined): Issue[] {
  const out: Issue[] = [];
  for (const level of plan.levels) for (const o of level.openings) if (roomIds.has(o.room)) out.push(...validateOpening(plan, level, o, at));
  return out;
}

export interface NewOpening { type: 'door' | 'window'; width?: number; height?: number; sill?: number; offset?: number; hinge?: Opening['hinge']; swing?: Opening['swing'] }

/** Adds a door or window to edge number `edgeIndex` of a room (edge i runs from corner i to corner i+1). Centred unless `offset` is given. */
export function addOpening(plan: Plan, roomId: Id, edgeIndex: number, input: NewOpening): OpeningResult {
  const level = findRoomLevel(plan, roomId);
  const room = level?.rooms.find((r) => r.id === roomId);
  if (!level || !room) return bad('room.notFound', `No room ${roomId}.`, { room: roomId });
  const n = room.ring.length;
  if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= n) return bad('opening.edgeMissing', 'That wall does not exist.');
  const edge: [Id, Id] = [room.ring[edgeIndex], room.ring[(edgeIndex + 1) % n]];
  const frame = edgeFrame((id) => plan.vertices[id], edge);
  if (!frame) return bad('opening.edgeMissing', 'That wall does not exist.');
  const d = DEFAULTS[input.type];
  const width = input.width ?? d.width;
  const opening: Opening = {
    id: nextId('o', plan.levels.flatMap((l) => l.openings.map((x) => x.id))), type: input.type, room: roomId, edge,
    offset: Math.round((input.offset ?? (frame.len - width) / 2) * 1000) / 1000, width, height: input.height ?? d.height, sill: input.sill ?? d.sill,
    leafThickness: input.type === 'door' ? 0.05 : 0.04, hinge: input.hinge ?? 'start', swing: input.swing ?? 'in', locked: false,
  };
  const issues = validateOpening(plan, level, opening);
  if (issues.length) return { ok: false, issues };
  level.openings.push(opening);
  return { ok: true, opening, warnings: [] };
}

export type OpeningPatch = Partial<Pick<Opening, 'type' | 'offset' | 'width' | 'height' | 'sill' | 'leafThickness' | 'hinge' | 'swing' | 'locked'>>;

/** Changes any number or option of an opening. Refused (nothing changes) if the result would not fit. */
export function updateOpening(plan: Plan, openingId: Id, patch: OpeningPatch): OpeningResult {
  for (const level of plan.levels) {
    const i = level.openings.findIndex((o) => o.id === openingId);
    if (i < 0) continue;
    const next: Opening = { ...level.openings[i], ...patch };
    const issues = validateOpening(plan, level, next);
    if (issues.length) return { ok: false, issues };
    level.openings[i] = next;
    return { ok: true, opening: next, warnings: [] };
  }
  return bad('opening.notFound', `No opening ${openingId}.`, { opening: openingId });
}

export function removeOpening(plan: Plan, openingId: Id): OpeningResult {
  for (const level of plan.levels) {
    const i = level.openings.findIndex((o) => o.id === openingId);
    if (i >= 0) { const [opening] = level.openings.splice(i, 1); return { ok: true, opening, warnings: [] }; }
  }
  return bad('opening.notFound', `No opening ${openingId}.`, { opening: openingId });
}
