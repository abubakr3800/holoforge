import { describe, expect, it } from 'vitest';
import { analyzeBuilding, importBuilding } from '../src/building';
import { createEmptyPlan } from '../src/plan';

type P = [number, number, number];
/** A box as 12 triangles (top faces up, bottom faces down). */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number[] {
  const tri = (a: P, b: P, c: P) => [...a, ...b, ...c];
  const quad = (a: P, b: P, c: P, d: P) => [...tri(a, b, c), ...tri(a, c, d)];
  return [
    ...quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]), // up
    ...quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]), // down
    ...quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]),
    ...quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]),
    ...quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]),
    ...quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]),
  ];
}
/** Four outer walls (0.2 thick) around 0..6 x 0..4, from y0 to y1. */
const shell = (y0: number, y1: number) => [
  ...box(-0.2, y0, -0.2, 0, y1, 4.2), ...box(6, y0, -0.2, 6.2, y1, 4.2), ...box(0, y0, -0.2, 6, y1, 0), ...box(0, y0, 4, 6, y1, 4.2),
];

function twoStoreyBuilding(): number[] {
  return [
    ...box(0, -0.2, 0, 2.9, 0, 4), ...box(3.1, -0.2, 0, 6, 0, 4),   // two room floors, one wall apart
    ...shell(0, 3), ...box(2.9, 0, 0, 3.1, 3, 4),                    // level 1 walls and the wall between its rooms
    ...box(-0.2, 2.8, -0.2, 6.2, 3, 4.2),                            // slab: underside at 2.8, top (= level 2 floor) at 3.0
    ...shell(3, 6),                                                  // level 2 walls
    ...box(-0.2, 5.8, -0.2, 6.2, 6, 4.2),                            // roof: nothing stands on it
    ...box(1, 0, 1, 2, 0.75, 1.6),                                   // a table: too small to be a floor
  ];
}

describe('reading a building from triangles', () => {
  it('finds two levels, their rooms, heights and wall thickness', () => {
    const a = analyzeBuilding(new Float32Array(twoStoreyBuilding()));
    expect(a.warnings).toEqual([]);
    expect(a.levels).toHaveLength(2);
    expect(a.levels[0]).toMatchObject({ floorY: 0, height: 3, slab: 0.2 });
    expect(a.levels[0].rooms).toHaveLength(2);
    expect(a.levels[1].floorY).toBeCloseTo(3, 6);
    expect(a.levels[1].rooms).toHaveLength(1);
    expect(a.levels[1].height).toBeCloseTo(3, 6);
    expect(a.wallThickness).toBeCloseTo(0.2, 2);
  });
  it('does not take a roof, a table top or an empty model for a floor', () => {
    expect(analyzeBuilding(new Float32Array(box(0, 0, 0, 5, 0.2, 5))).levels).toEqual([]);   // a slab with nothing on it
    expect(analyzeBuilding(new Float32Array([])).warnings).toEqual([{ code: 'building.noFloors' }]);
  });
  it('builds levels and rooms in an empty plan and adds levels on top of an existing one', () => {
    const plan = createEmptyPlan();
    const a = analyzeBuilding(new Float32Array(twoStoreyBuilding()));
    const r = importBuilding(plan, a);
    expect(r).toMatchObject({ levels: 2, rooms: 3, skipped: 0 });
    expect(plan.levels.map((l) => l.rooms.length)).toEqual([2, 1]);
    expect(plan.levels[0].name.en).toBe('Ground');
    expect(plan.levels.map((l) => l.id)).toEqual(['L0', 'L1']);
    expect(plan.wallThickness).toBeCloseTo(0.2, 2);
    expect(plan.levels[0].rooms[0].height).toBeCloseTo(2.8, 6);
    const again = importBuilding(plan, a);
    expect(again.levels).toBe(2);
    expect(plan.levels).toHaveLength(4);
    expect(plan.levels[2].name.en).toBe('Level 3');
  });
});
