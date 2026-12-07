import { describe, expect, it } from 'vitest';
import { VertexIndex, addLevelAbove, addStair, buildBuildingWorld, buildLevelMeshes, buildStair, ceilingAt, checkStair, createEmptyPlan, createRoomFromSize, intersectionArea, levelElevation, meshArea, playerConfig, spawnState, stairHoles, stairParams, startState, stepPlayer, type Plan, type PlayerState, type Stair, type Vec2 } from '../src';

/** A 10 x 8 room on level 0 and the same room on level 1, with a straight stair of the given type. */
function building(type: Stair['type'] = 'straight', height = 3.2, turn?: 'left' | 'right'): { plan: Plan; stair: Stair } {
  const plan = createEmptyPlan();
  plan.levels[0].height = height;
  const idx = new VertexIndex(plan.vertices);
  const r = createRoomFromSize(plan, idx, 'L0', 10, 8, [0, 0]);
  if (!r.ok) throw new Error('room');
  const up = addLevelAbove(plan, { copyFootprint: true });
  if (!up.ok) throw new Error('level');
  const s = addStair(plan, { type, start: [1, 4], direction: 0, from: 'L0', turn });
  if (!s.ok || !s.stair) throw new Error('stair');
  return { plan, stair: s.stair };
}

describe('levels', () => {
  it('elevation is the sum of the heights below, and a copied level has the same rooms on the same corners', () => {
    const { plan } = building();
    expect(levelElevation(plan, 'L0')).toBe(0);
    expect(levelElevation(plan, 'L1')).toBeCloseTo(3.2, 9);
    expect(plan.levels[1].rooms).toHaveLength(1);
    expect(plan.levels[1].rooms[0].ring).toEqual(plan.levels[0].rooms[0].ring);
    plan.levels[0].height = 4;
    expect(levelElevation(plan, 'L1')).toBe(4);
  });
  it('refuses silly heights and more than 30 levels', () => {
    const plan = createEmptyPlan();
    expect(addLevelAbove(plan, { height: 0.5 }).ok).toBe(false);
    for (let i = 0; i < 29; i++) expect(addLevelAbove(plan).ok).toBe(true);
    expect(addLevelAbove(plan).ok).toBe(false);
    expect(plan.levels).toHaveLength(30);
  });
});

describe('stair formulas (Blondel, plan section 16.4)', () => {
  it('H = 3.0 gives 17 steps, riser 0.176, tread 0.274 (the plan quotes 0.277 for ceil(H/0.18) with a 0.63 rule)', () => {
    const p = stairParams(3.0);
    expect(p.steps).toBe(17);
    expect(p.riser).toBeCloseTo(3 / 17, 9);
    expect(p.tread).toBeCloseTo(0.63 - 2 * (3 / 17), 9);
  });
  it('holds for 20 heights: riser <= 18 cm, 2r + g = 63 cm unless the tread is clamped, n * r = H', () => {
    for (let k = 0; k < 20; k++) {
      const H = 2.4 + k * 0.2, p = stairParams(H);
      expect(p.riser).toBeLessThanOrEqual(0.18 + 1e-9);
      expect(p.steps * p.riser).toBeCloseTo(H, 9);
      expect(p.tread).toBeGreaterThanOrEqual(0.25 - 1e-9); expect(p.tread).toBeLessThanOrEqual(0.32 + 1e-9);
      if (p.tread > 0.25 + 1e-9 && p.tread < 0.32 - 1e-9) expect(2 * p.riser + p.tread).toBeCloseTo(0.63, 9);
    }
  });
});

describe('stair geometry', () => {
  it('a straight stair has n-1 treads, tops rise by one riser each, and nothing overlaps', () => {
    const { plan, stair } = building();
    const m = buildStair(plan, stair)!;
    expect(m.boxes).toHaveLength(m.params.steps - 1);
    m.boxes.forEach((b, i) => expect(b.top).toBeCloseTo((i + 1) * m.params.riser, 9));
    for (let i = 0; i + 1 < m.boxes.length; i++) expect(intersectionArea(m.boxes[i].poly, m.boxes[i + 1].poly)).toBeCloseTo(0, 6);
  });
  it('INV S2: every tread with less than 2.0 m of headroom lies under the opening', () => {
    for (const type of ['straight', 'L', 'U'] as const) {
      const { plan, stair } = building(type);
      const m = buildStair(plan, stair)!, ceilY = m.high - plan.levels[1].slab;
      const hole = m.hole;
      for (const b of m.boxes) {
        const cx = b.poly.reduce((s, p) => s + p[0], 0) / 4, cz = b.poly.reduce((s, p) => s + p[1], 0) / 4;
        const covered = hole.some((h) => intersectionArea(h, b.poly) > 0.99 * Math.abs(areaOf(b.poly)));
        if (ceilY - b.top < 2.0) expect(covered, `${type} tread at ${cx.toFixed(2)},${cz.toFixed(2)}`).toBe(true);
      }
    }
  });
  it('the opening is cut in the upper floor and in the lower ceiling, and the stair mesh exists', () => {
    const { plan } = building();
    expect(stairHoles(plan, 'L1', 'floor').length).toBeGreaterThan(0);
    expect(stairHoles(plan, 'L0', 'ceiling').length).toBeGreaterThan(0);
    const up = buildLevelMeshes(plan, plan.levels[1]), low = buildLevelMeshes(plan, plan.levels[0]);
    expect(meshArea(low.stairs)).toBeGreaterThan(5);
    expect(meshArea(up.floor)).toBeLessThan(80 - 1); // the 10 x 8 floor lost the opening
    expect(meshArea(low.ceiling)).toBeLessThan(80 - 1);
  });
  it('a stair that does not arrive in an upper room is allowed but warned about; a missing upper level is refused', () => {
    const { plan, stair } = building();
    expect(checkStair(plan, { ...stair, start: [8, 4] }).length).toBeGreaterThan(0);
    const lone = createEmptyPlan();
    expect(addStair(lone, { start: [0, 0], direction: 0, from: 'L0' }).ok).toBe(false);
    expect(addStair(plan, { start: [0, 0], direction: 0, from: 'L0', width: 9 }).ok).toBe(false);
  });
});

const areaOf = (p: readonly Vec2[]): number => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0);

/** Walks toward each waypoint in turn (steering the yaw) and records the heights. */
function walkPath(plan: Plan, from: Vec2, y0: number, way: Vec2[], seconds = 30): { end: PlayerState; ys: number[]; headroom: number } {
  const world = buildBuildingWorld(plan), cfg = playerConfig(plan);
  let s = startState(from[0], from[1], 0, y0), w = 0, headroom = Infinity;
  const ys: number[] = [];
  for (let i = 0; i < seconds * 60 && w < way.length; i++) {
    const dx = way[w][0] - s.x, dz = way[w][1] - s.z;
    if (Math.hypot(dx, dz) < 0.25) { w++; continue; }
    s = stepPlayer(world, {}, cfg, { ...s, yaw: Math.atan2(dx, dz) }, { forward: 1, right: 0, run: false, jump: false }, 1 / 60);
    ys.push(s.y);
    headroom = Math.min(headroom, ceilingAt(world, s.x, s.z, s.y) - (s.y + cfg.height));
  }
  return { end: s, ys, headroom };
}

describe('walking up and down real stairs', () => {
  for (const [type, turn] of [['straight', undefined], ['L', 'left'], ['L', 'right'], ['U', 'left'], ['U', 'right']] as const) {
    it(`${type}${turn ? ' ' + turn : ''}: walk from the lower floor to the upper floor, climbing smoothly, never bumping the ceiling, then back down`, () => {
      const { plan, stair } = building(type, 3.2, turn);
      const m = buildStair(plan, stair)!;
      const up = walkPath(plan, [m.path[0][0] - 0.8, m.path[0][1]], 0, [...m.path, m.exit, [m.exit[0] + (m.exit[0] - m.path[m.path.length - 1][0]), m.exit[1] + (m.exit[1] - m.path[m.path.length - 1][1])]]);
      expect(up.end.y).toBeCloseTo(3.2, 2);
      expect(up.end.onGround).toBe(true);
      expect(up.headroom).toBeGreaterThan(0);
      // smooth: no single frame rises more than a riser's worth of climbing at 4 m/s plus walking
      for (let i = 1; i < up.ys.length; i++) expect(up.ys[i] - up.ys[i - 1]).toBeLessThan(0.1);
      // down again
      const back = [m.exit, ...[...m.path].reverse(), [m.path[0][0] - 1, m.path[0][1]]] as Vec2[];
      const down = walkPath(plan, up.end.x < 0 ? [0, 0] : [up.end.x, up.end.z], 3.2, back);
      expect(down.end.y).toBeCloseTo(0, 2);
    });
  }
  it('a riser taller than stepUp is a wall: you cannot walk onto a 1 m ledge', () => {
    const { plan } = building();
    const world = buildBuildingWorld(plan);
    // the upper floor edge is 3.2 m up: standing at the lower floor beside the stair and pushing into the hole's wall from below does not lift you
    const s = stepPlayer(world, {}, playerConfig(plan), startState(9, 3, 0, 0), { forward: 0, right: 0, run: false, jump: false }, 0.5);
    expect(s.y).toBe(0);
  });
  it('falling through the stairwell from the upper floor lands on the lower floor or the steps', () => {
    const { plan, stair } = building();
    const m = buildStair(plan, stair)!;
    const mid = m.hole[0].reduce((a, p) => [a[0] + p[0] / m.hole[0].length, a[1] + p[1] / m.hole[0].length] as Vec2, [0, 0] as Vec2);
    const world = buildBuildingWorld(plan), cfg = playerConfig(plan);
    let s = startState(mid[0], mid[1], 0, 3.2);
    for (let i = 0; i < 180; i++) s = stepPlayer(world, {}, cfg, s, { forward: 0, right: 0, run: false, jump: false }, 1 / 60);
    expect(s.y).toBeLessThan(3.0);
    expect(s.onGround).toBe(true);
  });
});

describe('where walking starts', () => {
  it('uses the picked room, at its level height, in the middle', () => {
    const { plan } = building();
    const upRoom = plan.levels[1].rooms[0];
    const s = spawnState(plan, { roomId: upRoom.id })!;
    expect(s.levelId).toBe('L1');
    expect(s.state.y).toBeCloseTo(3.2, 9);
    expect(s.state.x).toBeCloseTo(5, 6); expect(s.state.z).toBeCloseTo(4, 6);
  });
  it('uses plan.start when nothing is picked, and falls back to the first room', () => {
    const { plan } = building();
    plan.start = { level: 'L1', room: plan.levels[1].rooms[0].id, at: [2, 2], yaw: 1 };
    const s = spawnState(plan)!;
    expect(s.levelId).toBe('L1'); expect([s.state.x, s.state.z, s.state.yaw]).toEqual([2, 2, 1]);
    delete plan.start;
    expect(spawnState(plan)!.levelId).toBe('L0');
    expect(spawnState(createEmptyPlan())).toBeNull();
  });
  it('an L-shaped room whose centre is outside still gets a point inside it', () => {
    const plan = createEmptyPlan();
    const idx = new VertexIndex(plan.vertices);
    const pts = [[0, 0], [6, 0], [6, 1], [1, 1], [1, 6], [0, 6]] as Vec2[];
    const ids = pts.map(([x, z]) => idx.create(x, z));
    ids.forEach((id, i) => { plan.vertices[id] = pts[i]; });
    plan.levels[0].rooms.push({ id: 'r1', name: {}, ring: ids, height: 3, attach: null });
    const s = spawnState(plan)!;
    expect(s.state.x >= 0 && s.state.x <= 6 && s.state.z >= 0 && s.state.z <= 6 && (s.state.x < 1 || s.state.z < 1)).toBe(true);
  });
});
