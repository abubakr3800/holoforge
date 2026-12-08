import { expect, test } from 'vitest';
import { importBuilding, type Plan } from '@holoforge/plan-kernel';
import { applyDrag, dragMoves, hitWall, insertCorner } from './wallEdit';
test('drag a wall, then add a corner', () => {
  const plan = { levels: [], vertices: {}, wallThickness: 0.1 } as unknown as Plan;
  importBuilding(plan, { levels: [{ floorY: 0, height: 3, slab: 0.2, rooms: [[[0, 0], [4, 0], [4, 3], [0, 3]]] }], warnings: [] });
  const id = plan.levels[0]!.id, hit = hitWall(plan, id, [4, 1.5], 0.1)!;
  expect(applyDrag(plan, dragMoves(plan, hit, [4, 1.5], [5, 2], true)).ok).toBe(true);
  expect(Math.max(...Object.values(plan.vertices).map((v) => v[0]))).toBeCloseTo(5);
  expect(insertCorner(plan, id, hitWall(plan, id, [5, 1.5], 0.1)!)).toBe(true);
  expect(plan.levels[0]!.rooms[0]!.ring).toHaveLength(5);
});
