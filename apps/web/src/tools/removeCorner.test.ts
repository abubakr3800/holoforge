import { expect, test } from 'vitest';
import { importBuilding, type Plan } from '@holoforge/plan-kernel';
import { removeCorner } from './removeCorner';
test('removes a corner, but not below three', () => {
  const plan = { levels: [], vertices: {}, wallThickness: 0.1 } as unknown as Plan;
  importBuilding(plan, { levels: [{ floorY: 0, height: 3, slab: 0.2, rooms: [[[0, 0], [4, 0], [4, 3], [0, 3]]] }], warnings: [] });
  const level = plan.levels[0]!;
  expect(removeCorner(plan, level.id, [4, 3], 0.1)).toBe('removed');
  expect(level.rooms[0]!.ring).toHaveLength(3);
  expect(removeCorner(plan, level.id, [0, 0], 0.1)).toBe('refused');
});
