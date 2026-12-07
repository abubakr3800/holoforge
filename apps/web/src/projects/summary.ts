/** Facts about a plan for the projects list: how many rooms, how much floor area, how many levels. */
import { roomRing, signedArea, type Plan } from '@holoforge/plan-kernel';

export interface PlanSummary { rooms: number; area: number; levels: number }

export function summarize(plan: Plan): PlanSummary {
  let rooms = 0, area = 0;
  for (const level of plan.levels) for (const room of level.rooms) {
    const ring = roomRing(plan, room);
    if (!ring) continue;
    rooms++; area += Math.abs(signedArea(ring));
  }
  return { rooms, area: Math.round(area * 100) / 100, levels: plan.levels.length };
}
