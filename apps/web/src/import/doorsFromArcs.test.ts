import { expect, test } from 'vitest';
import { importBuilding, type Plan } from '@holoforge/plan-kernel';
import { addDoors } from './doorsFromArcs';
test('quarter arc next to a wall becomes a door', () => {
  const plan = { levels: [], vertices: {}, wallThickness: 0.2 } as unknown as Plan;
  importBuilding(plan, { levels: [{ floorY: 0, height: 3, slab: 0.2, rooms: [[[0, 0], [4, 0], [4, 3], [0, 3]]] }], wallThickness: 0.1, warnings: [] });
  expect(addDoors(plan, [{ hinge: [1, -0.05], ends: [[1.9, -0.05], [1, 0.85]] }])).toBe(1);
});
