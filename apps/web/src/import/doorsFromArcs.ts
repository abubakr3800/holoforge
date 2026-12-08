/** CAD door symbol (a quarter arc) -> door opening on the nearest room wall. Points are plan [x, z] metres. */
import { addOpening, roomRing, type Id, type Plan, type Vec2 } from '@holoforge/plan-kernel';

export interface DoorArc { hinge: Vec2; ends: [Vec2, Vec2] }

export function addDoors(plan: Plan, arcs: DoorArc[]): number {
  let added = 0;
  for (const arc of arcs) {
    const radius = Math.hypot(arc.ends[0][0] - arc.hinge[0], arc.ends[0][1] - arc.hinge[1]);
    if (radius < 0.55 || radius > 1.4) continue;
    const found: { room: Id; edge: number; offset: number; width: number; dist: number }[] = [];
    for (const level of plan.levels) for (const room of level.rooms) {
      const ring = roomRing(plan, room) ?? [];
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.55) return;
        const local = (p: Vec2) => [((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len, Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / len] as const;
        const [t0, d0] = local(arc.hinge);
        for (const end of arc.ends) { // the closed leaf lies along the wall
          const [t1, d1] = local(end);
          if (d0 > 0.35 || d1 > 0.35 || Math.abs(t1 - t0) < radius * 0.95 || Math.min(t0, t1) < -0.2 || Math.max(t0, t1) > len + 0.2) continue;
          const width = +Math.min(radius, len).toFixed(3);
          found.push({ room: room.id, edge: i, width, offset: Math.max(0, Math.min(len - width, Math.min(t0, t1))), dist: d0 + d1 });
        }
      });
    }
    for (const f of found.sort((x, y) => x.dist - y.dist)) {
      if (addOpening(plan, f.room, f.edge, { type: 'door', width: f.width, offset: Math.floor(f.offset * 1000) / 1000 }).ok) { added++; break; }
    }
  }
  return added;
}
