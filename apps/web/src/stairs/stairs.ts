/**
 * Stairs and door links: pure maths (no DOM, no three.js).
 *
 * A stair joins two levels. Its `start` is the middle of the first riser at the BOTTOM of the flight and `direction` is the
 * angle (radians, plan x toward plan z) the flight climbs toward, so it is stored on its `from` level but always rises from the lower
 * of the two floors. The number of steps comes from the height between the two floors (riser about 17.5 cm, tread 28 cm).
 * Floors: for an Aura scene the facade's floors (ground / first / second); otherwise the levels' heights added up.
 */
import { edgeFrame, findLevel, pointInPolygon, roomRing, type Id, type Level, type Plan, type Room, type Stair, type Vec2 } from '@holoforge/plan-kernel';
import { dimOf, levelBands } from '../lab/labDims';
import { isLabLevels } from '../lab/labModel';

export const RISER = 0.175, TREAD = 0.28, STAIR_WIDTH = 1.2;

/** Height of a level's floor above the ground, metres. */
export function levelBase(plan: Plan, levelId: Id): number {
  if (plan.lighting && isLabLevels(plan)) { const i = plan.levels.findIndex((l) => l.id === levelId); return levelBands(dimOf(plan.lighting.raw))[Math.max(i, 0)].y0; }
  let y = 0;
  for (const l of plan.levels) { if (l.id === levelId) return y; y += l.height; }
  return 0;
}

export interface StairGeo { low: number; rise: number; steps: number; riser: number; tread: number; run: number; dir: Vec2; side: Vec2; outline: Vec2[]; treads: [Vec2, Vec2][]; end: Vec2 }

/** Shape and step count of a stair, or null when its two levels are missing or on the same floor. */
export function stairGeometry(plan: Plan, s: Pick<Stair, 'start' | 'direction' | 'width' | 'from' | 'to'>): StairGeo | null {
  if (!findLevel(plan, s.from) || !findLevel(plan, s.to)) return null;
  const a = levelBase(plan, s.from), b = levelBase(plan, s.to), rise = Math.abs(b - a);
  if (rise < 0.2) return null;
  const steps = Math.max(2, Math.ceil(rise / RISER - 1e-9)), riser = rise / steps, run = steps * TREAD;
  const dir: Vec2 = [Math.cos(s.direction), Math.sin(s.direction)], side: Vec2 = [-dir[1], dir[0]], hw = s.width / 2;
  const at = (u: number, v: number): Vec2 => [s.start[0] + dir[0] * u + side[0] * v, s.start[1] + dir[1] * u + side[1] * v];
  const treads: [Vec2, Vec2][] = [];
  for (let i = 1; i < steps; i++) treads.push([at(i * TREAD, -hw), at(i * TREAD, hw)]);
  return { low: Math.min(a, b), rise, steps, riser, tread: TREAD, run, dir, side, outline: [at(0, -hw), at(run, -hw), at(run, hw), at(0, hw)], treads, end: at(run, 0) };
}

/** Every stair of the plan with the level it is stored on. */
export const allStairs = (plan: Plan): { stair: Stair; level: Level }[] => plan.levels.flatMap((level) => level.stairs.map((stair) => ({ stair, level })));

/** The stairs a level's plan should show: the ones that start on it and the ones that arrive on it. */
export const stairsOnLevel = (plan: Plan, levelId: Id): Stair[] => allStairs(plan).filter(({ stair }) => stair.from === levelId || stair.to === levelId).map((x) => x.stair);

// ---- door links ------------------------------------------------------------------------------------------------------

export interface DoorLink { id: Id; type: 'door' | 'window'; from: Room; to: Room | null; at: Vec2; sill: number; height: number }

/** For each door and window: the room it is cut in, the room on its other side (null = outside), and where its middle is. */
export function doorLinks(plan: Plan, level: Level): DoorLink[] {
  const out: DoorLink[] = [];
  for (const o of level.openings) {
    const from = level.rooms.find((r) => r.id === o.room), f = edgeFrame((id) => plan.vertices[id], o.edge);
    if (!from || !f) continue;
    const mid = o.offset + o.width / 2, d = plan.wallThickness;
    const P = (u: number, depth: number): Vec2 => [f.a[0] + f.dir[0] * u + f.out[0] * depth, f.a[1] + f.dir[1] * u + f.out[1] * depth];
    const probe = P(mid, d + 0.3);
    const to = level.rooms.find((r) => r.id !== from.id && (() => { const ring = roomRing(plan, r); return !!ring && pointInPolygon(probe, ring); })()) ?? null;
    out.push({ id: o.id, type: o.type, from, to, at: P(mid, d / 2), sill: o.sill, height: o.height });
  }
  return out;
}
