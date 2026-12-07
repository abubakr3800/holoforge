/**
 * Levels (floors) of a building: where each one stands and how to add one above.
 *
 * PURPOSE: the plan stores each level's floor-to-floor height; the height of a floor above the ground is the sum of the heights below it,
 * so changing one level's height moves every level above it. Nothing else is stored, so nothing can disagree.
 * INPUTS/OUTPUTS: plain plan data in, numbers or an edit result out (no DOM, no three.js).
 * WHY IT IS FAST: a plan has a handful of levels, so a scan is cheaper than any index.
 * HOW TO TEST: test/levels.test.ts.
 */
import type { Id, Level, Plan } from './model';
import { findLevel, nextId } from './plan';

/** Height of a level's floor above the ground (metres): the sum of the heights of the levels below it. */
export function levelElevation(plan: Plan, levelId: Id): number {
  let y = 0;
  for (const l of plan.levels) { if (l.id === levelId) return y; y += l.height; }
  return 0;
}

/** The level directly above `levelId`, if any. */
export function levelAbove(plan: Plan, levelId: Id): Level | undefined {
  const i = plan.levels.findIndex((l) => l.id === levelId);
  return i >= 0 ? plan.levels[i + 1] : undefined;
}

/** Total height of the building (top of the highest level). */
export const buildingHeight = (plan: Plan): number => plan.levels.reduce((s, l) => s + l.height, 0);

export type AddLevelResult = { ok: true; level: Level } | { ok: false; message: string };

/**
 * Adds a new level on top. `copyFootprint` gives it the same rooms as the level below (same corner points, so the walls line up;
 * doors, stairs and furniture are not copied). Height defaults to the level below, so a new floor looks like the old one.
 */
export function addLevelAbove(plan: Plan, opts: { copyFootprint?: boolean; height?: number } = {}): AddLevelResult {
  const top = plan.levels[plan.levels.length - 1];
  if (!top) return { ok: false, message: 'The plan has no level to build on.' };
  if (plan.levels.length >= 30) return { ok: false, message: 'A building can have at most 30 levels.' };
  const height = opts.height ?? top.height;
  if (!(height >= 1 && height <= 30)) return { ok: false, message: 'A level must be between 1 m and 30 m high.' };
  const id = nextId('L', plan.levels.map((l) => l.id));
  const n = plan.levels.length + 1;
  const level: Level = { id, name: { en: `Level ${n}`, ar: `الدور ${n}` }, height, slab: top.slab, rooms: [], openings: [], stairs: [], props: [] };
  if (opts.copyFootprint) {
    const used = plan.levels.flatMap((l) => l.rooms.map((r) => r.id));
    for (const room of top.rooms) {
      const rid = nextId('r', used); used.push(rid);
      level.rooms.push({ ...room, id: rid, ring: [...room.ring], name: { ...room.name }, attach: null, height: Math.min(room.height, height - top.slab), ...(room.finish ? { finish: { ...room.finish } } : {}) });
    }
  }
  plan.levels.push(level);
  return { ok: true, level };
}

/** The level that a fixture index (in `plan.levels`) refers to, if it still exists. */
export const levelByIndex = (plan: Plan, index: number): Level | undefined => plan.levels[index];
export { findLevel };
