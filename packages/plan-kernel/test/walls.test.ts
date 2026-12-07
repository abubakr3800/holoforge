import { describe, expect, it } from 'vitest';
import { createEmptyPlan } from '../src/plan';
import { VertexIndex } from '../src/graph';
import { createRoom, createRoomFromSize } from '../src/rooms';
import { wallRegion } from '../src/walls';
import { regionArea } from '../src/geometry/clip';

const build = (rooms: [number, number, number, number][], t = 0.2) => {
  const plan = createEmptyPlan(); plan.wallThickness = t;
  const idx = new VertexIndex(plan.vertices);
  for (const [w, d, x, z] of rooms) createRoomFromSize(plan, idx, 'L0', w, d, [x, z]);
  return plan;
};

describe('wallRegion', () => {
  it('one 4 x 3 room: ring of wall = (4+2t)(3+2t) - 4*3', () => {
    const plan = build([[4, 3, 0, 0]]);
    expect(regionArea(wallRegion(plan, plan.levels[0]))).toBeCloseTo(4.4 * 3.4 - 12, 6);
  });
  it('thickness is editable: doubling it changes the area accordingly', () => {
    const plan = build([[4, 3, 0, 0]], 0.4);
    expect(regionArea(wallRegion(plan, plan.levels[0]))).toBeCloseTo(4.8 * 3.8 - 12, 6);
  });
  it('plan section 5.2: 4x3 and 3x3 rooms 0.2 apart share exactly one wall', () => {
    const plan = build([[4, 3, 0, 0], [3, 3, 4.2, 0]]);
    // Outer box (4+0.2+3+0.4) x (3+0.4) minus the two rooms.
    expect(regionArea(wallRegion(plan, plan.levels[0]))).toBeCloseTo(7.6 * 3.4 - 12 - 9, 6);
  });
  it('no rooms or zero thickness gives no walls', () => {
    expect(wallRegion(build([]), createEmptyPlan().levels[0])).toEqual([]);
    const plan = build([[4, 3, 0, 0]], 0);
    expect(wallRegion(plan, plan.levels[0])).toEqual([]);
  });
  it('the band of a single room has one hole (the room)', () => {
    const plan = build([[4, 3, 0, 0]]);
    const region = wallRegion(plan, plan.levels[0]);
    expect(region).toHaveLength(1);
    expect(region[0].holes).toHaveLength(1);
  });
});

describe('wallRegion on a concave room', () => {
  it('L room: band area = perimeter*t + t² * (convex corners - reflex corners)', () => {
    const plan = createEmptyPlan(); const idx = new VertexIndex(plan.vertices);
    createRoom(plan, idx, 'L0', { points: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] });
    // perimeter 16, 5 convex and 1 reflex corner, t = 0.2: 16*0.2 + 0.04*(5-1) = 3.36
    expect(regionArea(wallRegion(plan, plan.levels[0]))).toBeCloseTo(3.36, 6);
  });
});

describe('wallRegion output is clean (no spikes or duplicate points)', () => {
  it.each([0.2, 0.4])('three rectangular rooms, thickness %s: outer + 3 holes, 4 corners each', (t) => {
    const plan = build([[6, 4, 0, 0], [4, 4, 6.2, 0], [10.2, 1.6, 0, 4.2]], t);
    const region = wallRegion(plan, plan.levels[0]);
    expect(region).toHaveLength(1);
    expect(region[0].outer).toHaveLength(4);
    expect(region[0].holes.map((h) => h.length)).toEqual([4, 4, 4]);
  });
});
