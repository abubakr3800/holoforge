/** Creating a plan and looking things up in it. */
import { SCHEMA_ID, type Id, type Level, type Plan, type Room, type Vec2 } from './model';

/** A new environment: no vertices, one empty ground level (3.2 m floor to floor, 0.2 m slab). */
export function createEmptyPlan(): Plan {
  return {
    schema: SCHEMA_ID, units: 'm', wallThickness: 0.2, vertices: {},
    levels: [{
      id: 'L0', name: { ar: 'الأرضي', en: 'Ground' }, height: 3.2, slab: 0.2,
      rooms: [], openings: [], stairs: [], props: [],
    }],
  };
}

export function findLevel(plan: Plan, levelId: Id): Level | undefined {
  return plan.levels.find((l) => l.id === levelId);
}

/** The level that holds a room, found by scanning (levels are few). */
export function findRoomLevel(plan: Plan, roomId: Id): Level | undefined {
  return plan.levels.find((l) => l.rooms.some((r) => r.id === roomId));
}

/** A room's corner points. Returns null if any vertex id is missing (the plan is corrupt). */
export function roomRing(plan: Plan, room: Room): Vec2[] | null {
  const out: Vec2[] = [];
  for (const id of room.ring) {
    const v = plan.vertices[id];
    if (!v) return null;
    out.push(v);
  }
  return out;
}

/** Next unused id such as "r4": prefix + (highest number already used + 1). */
export function nextId(prefix: string, ids: Iterable<Id>): Id {
  let max = 0;
  for (const id of ids) {
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length));
      if (Number.isInteger(n) && n > max) max = n;
    }
  }
  return `${prefix}${max + 1}`;
}
