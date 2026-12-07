/** Walls (milestone E3 starts here; the 2D band is needed earlier so wall thickness is visible in the plan). */
import type { Level, Plan } from './model';
import { roomRing } from './plan';
import { wallBand, type PolyWithHoles } from './geometry/clip';

/**
 * Wall area of a level as polygons with holes, from the plan's wall thickness.
 * Two rooms placed one wall-thickness apart leave exactly one wall between them.
 */
export function wallRegion(plan: Plan, level: Level): PolyWithHoles[] {
  const rings = level.rooms.map((r) => roomRing(plan, r)).filter((r): r is NonNullable<typeof r> => r !== null);
  return wallBand(rings, plan.wallThickness);
}
