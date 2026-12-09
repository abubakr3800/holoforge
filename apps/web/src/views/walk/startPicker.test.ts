import { describe, expect, it } from 'vitest';
import { VertexIndex, createEmptyPlan, createRoomFromSize } from '@holoforge/plan-kernel';
import { roomAt, yawFromDrag } from './startPicker';

describe('start picker maths', () => {
  it('turns a drag into the yaw the walk camera uses (0 faces +z, the camera looks along (sin, cos))', () => {
    expect(yawFromDrag(0, 1)).toBeCloseTo(0);
    expect(yawFromDrag(1, 0)).toBeCloseTo(Math.PI / 2);
    const yaw = yawFromDrag(-3, -3);
    expect(Math.sin(yaw)).toBeCloseTo(-Math.SQRT1_2); expect(Math.cos(yaw)).toBeCloseTo(-Math.SQRT1_2);
  });
  it('finds the room under a point, and none outside', () => {
    const plan = createEmptyPlan();
    const made = createRoomFromSize(plan, new VertexIndex(plan.vertices), plan.levels[0].id, 4, 3, [0, 0]);
    expect(made.ok).toBe(true);
    const id = plan.levels[0].rooms[0].id;
    expect(roomAt(plan, plan.levels[0].id, 1, 1)).toBe(id);
    expect(roomAt(plan, plan.levels[0].id, 9, 9)).toBeNull();
  });
});
