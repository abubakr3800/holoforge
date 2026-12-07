/**
 * Stairs: how many steps, where each one is, where the hole in the floor above must be, and a check that you can really walk up.
 *
 * PURPOSE: turn a few numbers (start, direction, width, two levels) into real steps you can climb. Every step is a solid block from
 * the lower floor up to its tread, so the collision in walk.ts and the mesh in mesh.ts read exactly the same boxes.
 * RULES (Blondel / common building practice): the number of risers is ceil(H / 0.18); riser r = H / n; tread g = 0.63 - 2r clamped to 0.25..0.32.
 * HEADROOM: a step needs 2.0 m clear above its tread (up to the underside of the slab above). Steps that do not have it lie under the hole
 * in the upper floor, and the same hole is cut in the ceiling of the lower room, so you never bump your head.
 * The last riser is the upper floor itself, so a flight has n-1 treads (n risers).
 * INVARIANT: S1 every box top is low + k*r for a whole k; S2 the hole covers every tread with less than 2.0 m headroom; S3 treads of one flight never overlap.
 * WHY IT IS FAST: a stair is at most ~40 boxes; walking looks at them only when the player is inside their bounding box.
 * HOW TO TEST: test/stairs.test.ts (formulas for 20 heights, hole coverage, walk up and down).
 */
import type { Id, Plan, Stair, Vec2 } from './model';
import { findLevel, nextId } from './plan';
import { levelAbove, levelElevation } from './levels';
import { ensureCCW, pointInPolygon } from './geometry/polygon';
import { unionRings } from './geometry/clip';
import { roomRing } from './plan';
import type { EditResult } from './edit';
import type { Issue } from './rooms';

export const MAX_RISER = 0.18, MIN_TREAD = 0.25, MAX_TREAD = 0.32, BLONDEL = 0.63, HEADROOM = 2.0, DEFAULT_STAIR_WIDTH = 1.1, WELL_GAP = 0.1;

export interface StairParams { steps: number; riser: number; tread: number; rise: number }

/** Steps from the height between two floors (Blondel's rule 2r + g = 63 cm, tread kept between 25 and 32 cm). */
export function stairParams(rise: number): StairParams {
  const steps = Math.max(2, Math.ceil(rise / MAX_RISER - 1e-9));
  const riser = rise / steps;
  const tread = Math.min(MAX_TREAD, Math.max(MIN_TREAD, BLONDEL - 2 * riser));
  return { steps, riser, tread, rise };
}

/** One solid step: its footprint (counter-clockwise), the floor it starts from and the height of its top, both absolute. */
export interface StairBox { poly: Vec2[]; base: number; top: number; kind: 'tread' | 'landing' }

export interface StairModel {
  params: StairParams;
  boxes: StairBox[];
  /** Openings in the floor of the upper level (and in the ceiling of the lower one): where headroom is below 2 m. */
  hole: Vec2[][];
  /** The outline of everything (for the 2D plan). */
  outline: Vec2[][];
  /** Centre line from the first riser to the top step, and the point just beyond it on the upper floor. */
  path: Vec2[];
  exit: Vec2;
  low: number; high: number;
}

type Frame = { at: (u: number, v: number) => Vec2 };

/** The stair as boxes, or null if its levels are missing, not stacked directly, or the width is not positive. */
export function buildStair(plan: Plan, s: Stair): StairModel | null {
  const lower = findLevel(plan, s.from), upper = levelAbove(plan, s.from);
  if (!lower || !upper || upper.id !== s.to || !(s.width > 0)) return null;
  const low = levelElevation(plan, lower.id), high = levelElevation(plan, upper.id);
  const params = stairParams(high - low);
  const { steps: n, riser: r, tread: g } = params;
  const w = s.width, hw = w / 2;
  const d: Vec2 = [Math.cos(s.direction), Math.sin(s.direction)], left: Vec2 = [d[1], -d[0]];
  const f: Frame = { at: (u, v) => [s.start[0] + d[0] * u + left[0] * v, s.start[1] + d[1] * u + left[1] * v] };
  const rect = (u0: number, u1: number, v0: number, v1: number): Vec2[] => ensureCCW([f.at(u0, v0), f.at(u1, v0), f.at(u1, v1), f.at(u0, v1)]);
  const boxes: StairBox[] = [];
  const add = (poly: Vec2[], k: number, kind: StairBox['kind'] = 'tread') => boxes.push({ poly, base: low, top: low + k * r, kind });
  const turns = s.type !== 'straight' && n >= 4;
  const t = (s.turn ?? 'left') === 'left' ? 1 : -1;
  const path: Vec2[] = [f.at(0, 0)];
  let exit: Vec2;
  if (!turns) {
    for (let i = 1; i <= n - 1; i++) add(rect((i - 1) * g, i * g, -hw, hw), i);
    path.push(f.at((n - 1) * g, 0)); exit = f.at((n - 1) * g + 0.5, 0);
  } else {
    const a = Math.floor(n / 2), m = n - 1 - a, L1 = (a - 1) * g;
    for (let i = 1; i <= a - 1; i++) add(rect((i - 1) * g, i * g, -hw, hw), i);
    if (s.type === 'L') {
      add(rect(L1, L1 + w, -hw, hw), a, 'landing');
      const band = (j: number): [number, number] => t > 0 ? [hw + (j - 1) * g, hw + j * g] : [-(hw + j * g), -(hw + (j - 1) * g)];
      for (let j = 1; j <= m; j++) { const [v0, v1] = band(j); add(rect(L1, L1 + w, v0, v1), a + j); }
      path.push(f.at(L1 + hw, 0), f.at(L1 + hw, t * (hw + m * g))); exit = f.at(L1 + hw, t * (hw + m * g + 0.5));
    } else {
      const v0 = t > 0 ? -hw : -(hw + WELL_GAP + w), v1 = t > 0 ? hw + WELL_GAP + w : hw;
      add(rect(L1, L1 + w, v0, v1), a, 'landing');
      const c = t * (hw + WELL_GAP + hw), lo = c - hw, hi = c + hw;
      for (let j = 1; j <= m; j++) add(rect(L1 - j * g, L1 - (j - 1) * g, lo, hi), a + j);
      path.push(f.at(L1 + hw, 0), f.at(L1 + hw, c), f.at(L1 - m * g, c)); exit = f.at(L1 - m * g - 0.5, c);
    }
  }
  // the slab above sits on top of the lower level's clear space: headroom is measured to its underside
  const ceilY = high - upper.slab;
  const holePieces = boxes.filter((b) => ceilY - b.top < HEADROOM + 0.1).map((b) => b.poly);
  const hole = unionRings(holePieces).filter((p) => p.holes.length === 0).map((p) => p.outer);
  const outline = unionRings(boxes.map((b) => b.poly)).map((p) => p.outer);
  return { params, boxes, hole, outline, path, exit, low, high };
}

/** Every stair of the plan with the level it is stored on. */
export const allStairs = (plan: Plan): { stair: Stair; level: Plan['levels'][number] }[] => plan.levels.flatMap((level) => level.stairs.map((stair) => ({ stair, level })));

/** The stairs a level's plan shows: the ones that start on it and the ones that arrive on it. */
export const stairsOnLevel = (plan: Plan, levelId: Id): Stair[] => allStairs(plan).filter(({ stair }) => stair.from === levelId || stair.to === levelId).map((x) => x.stair);

/** The openings that stairs make in a level's FLOOR (stairs arriving from below) or CEILING (stairs leaving upward). */
export function stairHoles(plan: Plan, levelId: Id, surface: 'floor' | 'ceiling'): Vec2[][] {
  const out: Vec2[][] = [];
  for (const { stair } of allStairs(plan)) {
    if ((surface === 'floor' ? stair.to : stair.from) !== levelId) continue;
    const m = buildStair(plan, stair);
    if (m) out.push(...m.hole);
  }
  return out;
}

const issue = (message: string, severity: Issue['severity'] = 'error'): Issue => ({ code: 'stair.invalid', severity, message });

/** Checks a stair: both levels exist and are stacked, the foot is inside a room of the lower level, the top lands inside a room above. */
export function checkStair(plan: Plan, s: Stair): Issue[] {
  const m = buildStair(plan, s);
  if (!m) return [issue('A stair needs a lower level and the level directly above it.')];
  const out: Issue[] = [];
  const lower = findLevel(plan, s.from)!, upper = levelAbove(plan, s.from)!;
  const inside = (level: typeof lower, p: Vec2) => level.rooms.some((r) => { const ring = roomRing(plan, r); return !!ring && pointInPolygon(p, ring); });
  if (!inside(lower, m.path[0])) out.push(issue('The first step must stand inside a room of the lower level.'));
  if (!inside(upper, m.exit)) out.push(issue('The top of the stair must arrive inside a room of the upper level.'));
  if (m.boxes.some((b) => !inside(lower, centre(b.poly)))) out.push(issue('Part of the stair is outside the rooms of the lower level.', 'warning'));
  return out;
}
const centre = (p: Vec2[]): Vec2 => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];

/** Adds a stair. Refused (nothing changes) if the levels are not stacked or the width is not positive; problems with where it lands are warnings. */
export function addStair(plan: Plan, input: { type?: Stair['type']; start: Vec2; direction: number; width?: number; from: Id; turn?: Stair['turn'] }): EditResult & { stair?: Stair } {
  const lower = findLevel(plan, input.from), upper = lower && levelAbove(plan, input.from);
  if (!lower || !upper) return { ok: false, issues: [issue('Add a level above first: a stair joins two levels.')] };
  const stair: Stair = { id: nextId('s', plan.levels.flatMap((l) => l.stairs.map((x) => x.id))), type: input.type ?? 'straight', start: [input.start[0], input.start[1]], direction: input.direction, width: input.width ?? DEFAULT_STAIR_WIDTH, from: lower.id, to: upper.id, ...(input.turn ? { turn: input.turn } : {}) };
  if (!(stair.width >= 0.6 && stair.width <= 5)) return { ok: false, issues: [issue('Stair width must be between 0.6 m and 5 m.')] };
  lower.stairs.push(stair);
  return { ok: true, warnings: checkStair(plan, stair).filter((i) => i.severity === 'warning' || i.severity === 'error').map((i) => ({ ...i, severity: 'warning' as const })), stair };
}

export function updateStair(plan: Plan, id: Id, patch: Partial<Pick<Stair, 'type' | 'start' | 'direction' | 'width' | 'turn'>>): EditResult {
  const s = allStairs(plan).find((x) => x.stair.id === id)?.stair;
  if (!s) return { ok: false, issues: [issue(`No stair ${id}.`)] };
  if (patch.width !== undefined && !(patch.width >= 0.6 && patch.width <= 5)) return { ok: false, issues: [issue('Stair width must be between 0.6 m and 5 m.')] };
  Object.assign(s, patch);
  return { ok: true, warnings: checkStair(plan, s).map((i) => ({ ...i, severity: 'warning' as const })) };
}

export function removeStair(plan: Plan, id: Id): EditResult {
  for (const l of plan.levels) { const i = l.stairs.findIndex((s) => s.id === id); if (i >= 0) { l.stairs.splice(i, 1); return { ok: true, warnings: [] }; } }
  return { ok: false, issues: [issue(`No stair ${id}.`)] };
}
