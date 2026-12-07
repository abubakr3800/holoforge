import { describe, expect, it } from 'vitest';
import { VertexIndex, createEmptyPlan, createRoomFromSize } from '@holoforge/plan-kernel';
import { nearestEdge } from './edgeHit';

const plan = createEmptyPlan();
createRoomFromSize(plan, new VertexIndex(plan.vertices), 'L0', 4, 3); // corners (0,0) (4,0) (4,3) (0,3)

describe('nearestEdge', () => {
  it('finds the top wall and the distance along it', () => {
    expect(nearestEdge(plan, 'L0', 1.5, 0.2, 0.5)).toMatchObject({ room: 'r1', edge: 0, u: 1.5, length: 4 });
  });
  it('finds the right wall (edge 1) and the bottom wall (edge 2)', () => {
    expect(nearestEdge(plan, 'L0', 3.9, 1, 0.5)?.edge).toBe(1);
    expect(nearestEdge(plan, 'L0', 2, 3.1, 0.5)?.edge).toBe(2);
  });
  it('is null when no wall is within reach, and clamps beyond the ends', () => {
    expect(nearestEdge(plan, 'L0', 2, 1.5, 0.5)).toBeNull();
    expect(nearestEdge(plan, 'L0', 6, 0, 3)).toMatchObject({ edge: 0, u: 4 });
  });
});
