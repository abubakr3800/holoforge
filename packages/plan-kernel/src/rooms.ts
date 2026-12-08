/**
 * Making and checking rooms (milestone E1).
 *
 * Three ways in, one way through: a size, typed coordinates, or a drawn outline all become a list
 * of points, and every list goes through the same checks before anything is written to the plan.
 * Nothing is written unless every error check passes, so the plan can never hold a broken room.
 */
import { OVERLAP_EPSILON, MERGE_TOLERANCE, type Id, type LName, type Level, type Plan, type Room, type Vec2 } from './model';
import { addVertex, type VertexIndex } from './graph';
import { bbox, bboxesOverlap, cross, ensureCCW, isSimple, signedArea } from './geometry/polygon';
import { intersectionArea } from './geometry/clip';
import { snapMm } from './geometry/units';
import { findLevel, findRoomLevel, nextId, roomRing } from './plan';

export type IssueCode =
  | 'level.notFound' | 'room.notFound' | 'ring.tooFewPoints' | 'ring.clockwise' | 'ring.zeroEdge'
  | 'ring.duplicateVertex' | 'ring.selfCrossing' | 'ring.zeroArea' | 'ring.missingVertex'
  | 'room.badHeight' | 'room.overlap' | 'room.badSize' | 'vertex.notFound' | 'vertex.tooClose' | 'room.notRectangle' | 'room.attachLoop' | 'room.divideMiss'
  | 'opening.notFound' | 'opening.edgeMissing' | 'opening.badSize' | 'opening.outOfEdge' | 'opening.tooTall' | 'opening.overlap' | 'opening.dropped' | 'material.badValue' | 'material.badImage'
  | 'stair.invalid' | 'model.invalid' | 'prop.notFound' | 'fixture.invalid' | 'ies.invalid' | 'level.invalid';

/** One problem found. `code` is translated by the UI (AR/EN); `message` is the English text for logs and tests. */
export interface Issue {
  code: IssueCode;
  severity: 'error' | 'warning';
  message: string;
  params?: Record<string, number | string>;
}
const error = (code: IssueCode, message: string, params?: Issue['params']): Issue => ({ code, severity: 'error', message, params });

/** Rectangle from width (x) and depth (z), starting at `origin`. Counter-clockwise by construction. */
export function roomFromSize(width: number, depth: number, origin: Vec2 = [0, 0]): Vec2[] {
  const [x, z] = origin;
  return [[x, z], [x + width, z], [x + width, z + depth], [x, z + depth]];
}

/**
 * Cleans a typed or drawn point list: rounds to 1 mm, drops a repeated closing point, and turns
 * a clockwise outline counter-clockwise. It does not judge the shape (validatePoints does).
 */
export function roomFromCoords(points: readonly Vec2[]): Vec2[] {
  const pts = points.map(([x, z]) => [snapMm(x), snapMm(z)] as Vec2);
  const first = pts[0], last = pts[pts.length - 1];
  if (pts.length > 1 && first[0] === last[0] && first[1] === last[1]) pts.pop();
  return ensureCCW(pts);
}

const near = (a: Vec2, b: Vec2): boolean => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 <= MERGE_TOLERANCE ** 2;

/** True when every point lies on one straight line (a flat outline). A bow-tie also has zero signed area, so area alone cannot tell the two apart. */
function allCollinear(points: readonly Vec2[]): boolean {
  return points.every((p) => cross(points[0], points[1], p) === 0);
}

/** INV1 + INV2 + INV3 on raw points: enough corners, no repeated corners, no crossing, real area. */
export function validatePoints(points: readonly Vec2[]): Issue[] {
  const issues: Issue[] = [];
  if (points.length < 3) return [error('ring.tooFewPoints', 'A room needs at least 3 corners.', { count: points.length })];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (!near(points[i], points[j])) continue;
      const consecutive = j === i + 1 || (i === 0 && j === points.length - 1);
      issues.push(consecutive
        ? error('ring.zeroEdge', `Corners ${i + 1} and ${j + 1} are on top of each other (zero-length wall).`, { a: i + 1, b: j + 1 })
        : error('ring.duplicateVertex', `Corners ${i + 1} and ${j + 1} are within 1 cm: they would merge.`, { a: i + 1, b: j + 1 }));
    }
  }
  if (issues.length) return issues;
  if (allCollinear(points)) return [error('ring.zeroArea', 'The outline has no area.')];
  if (!isSimple(points)) return [error('ring.selfCrossing', 'The outline crosses itself.')];
  if (Math.abs(signedArea(points)) < 1e-6) return [error('ring.zeroArea', 'The outline has no area.')];
  return [];
}

/** INV5: warnings (not errors) for every room on the level that these points overlap, with the shared area. */
function overlapIssues(plan: Plan, level: Level, points: readonly Vec2[], skip?: Id): Issue[] {
  const box = bbox(points), out: Issue[] = [];
  for (const other of level.rooms) {
    if (other.id === skip) continue;
    const ring = roomRing(plan, other);
    if (!ring || !bboxesOverlap(box, bbox(ring))) continue;
    const area = intersectionArea(points, ring);
    if (area > OVERLAP_EPSILON) out.push({
      code: 'room.overlap', severity: 'warning', params: { room: other.id, area: Math.round(area * 1e4) / 1e4 },
      message: `Overlaps room ${other.id} by ${area.toFixed(2)} m².`,
    });
  }
  return out;
}

/** Default clear height of a room: the level's floor-to-floor height minus the slab. */
export function defaultRoomHeight(level: Level): number {
  return snapMm(level.height - level.slab);
}

export interface NewRoomInput { points: readonly Vec2[]; name?: LName; height?: number }
export type CreateRoomResult =
  | { ok: true; room: Room; warnings: Issue[] }
  | { ok: false; issues: Issue[] };

/**
 * Creates a room on a level from a list of points. Steps: clean the points, check them, check the
 * height, check overlaps (warning only), and only then add vertices and the room to the plan.
 * `plan` may be an immer draft: the function only mutates it, so the editor gets patches for free.
 */
export function createRoom(plan: Plan, index: VertexIndex, levelId: Id, input: NewRoomInput): CreateRoomResult {
  const level = findLevel(plan, levelId);
  if (!level) return { ok: false, issues: [error('level.notFound', `No level ${levelId}.`, { level: levelId })] };
  const points = roomFromCoords(input.points);
  const height = snapMm(input.height ?? defaultRoomHeight(level));
  const issues = validatePoints(points);
  if (!(height > 0)) issues.push(error('room.badHeight', 'Room height must be greater than 0.', { height }));
  if (issues.length) return { ok: false, issues };
  const warnings = overlapIssues(plan, level, points);
  const id = nextId('r', level.rooms.map((r) => r.id));
  const n = Number(id.slice(1));
  const ring = points.map(([x, z]) => addVertex(plan, index, x, z));
  const room: Room = { id, name: input.name ?? { en: `Room ${n}`, ar: `غرفة ${n}` }, ring, height, attach: null };
  level.rooms.push(room);
  return { ok: true, room, warnings };
}

/** Convenience for the "type 6, Tab, 4" flow: a width x depth rectangle at an origin. */
export function createRoomFromSize(plan: Plan, index: VertexIndex, levelId: Id, width: number, depth: number, origin: Vec2 = [0, 0], extra: Omit<NewRoomInput, 'points'> = {}): CreateRoomResult {
  if (!(width > 0) || !(depth > 0)) return { ok: false, issues: [error('room.badSize', 'Width and depth must be greater than 0.', { width, depth })] };
  return createRoom(plan, index, levelId, { ...extra, points: roomFromSize(width, depth, origin) });
}

/** Re-checks a stored room (INV1, INV2, INV3, INV5). Use after any edit; returns [] when everything is fine. */
export function validateRoom(plan: Plan, roomId: Id): Issue[] {
  const level = findRoomLevel(plan, roomId);
  const room = level?.rooms.find((r) => r.id === roomId);
  if (!level || !room) return [error('room.notFound', `No room ${roomId}.`, { room: roomId })];
  const ring = roomRing(plan, room);
  if (!ring) return [error('ring.missingVertex', 'The room refers to a vertex that does not exist.')];
  const issues = validatePoints(ring);
  if (!issues.length && signedArea(ring) < 0) issues.push(error('ring.clockwise', 'The room outline must be counter-clockwise.'));
  if (!(room.height > 0)) issues.push(error('room.badHeight', 'Room height must be greater than 0.', { height: room.height }));
  return issues.length ? issues : overlapIssues(plan, level, ring, room.id);
}
