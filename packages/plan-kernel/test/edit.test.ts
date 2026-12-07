import { describe, expect, it } from 'vitest';
import { createEmptyPlan, roomRing } from '../src/plan';
import { VertexIndex } from '../src/graph';
import { createRoom, createRoomFromSize, validateRoom } from '../src/rooms';
import { moveVertex, rectOf, removeRoom, setRoomSize } from '../src/edit';
import { signedArea } from '../src/geometry/polygon';

const fresh = () => { const plan = createEmptyPlan(); return { plan, idx: new VertexIndex(plan.vertices) }; };

describe('setRoomSize', () => {
  it('6 x 4 becomes 8 x 3 with the top-left corner fixed', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 6, 4, [2, 1]);
    expect(setRoomSize(plan, 'r1', 8, 3)).toEqual({ ok: true, warnings: [] });
    expect(rectOf(plan, plan.levels[0].rooms[0])).toEqual({ x: 2, z: 1, width: 8, depth: 3 });
    expect(signedArea(roomRing(plan, plan.levels[0].rooms[0])!)).toBe(24);
  });
  it('refuses zero size, non-rectangles and unknown rooms, changing nothing', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 6, 4);
    createRoom(plan, idx, 'L0', { points: [[10, 0], [14, 0], [14, 2], [12, 2], [12, 4], [10, 4]] });
    const before = JSON.stringify(plan);
    const code = (r: ReturnType<typeof setRoomSize>) => !r.ok && r.issues[0].code;
    expect(code(setRoomSize(plan, 'r1', 0, 4))).toBe('room.badSize');
    expect(code(setRoomSize(plan, 'r2', 5, 5))).toBe('room.notRectangle');
    expect(code(setRoomSize(plan, 'zz', 5, 5))).toBe('room.notFound');
    expect(JSON.stringify(plan)).toBe(before);
  });
  it('growing into a neighbour is allowed but warned about', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4);
    createRoomFromSize(plan, idx, 'L0', 4, 4, [4.2, 0]);
    const r = setRoomSize(plan, 'r1', 5, 4);
    expect(r.ok && r.warnings.map((w) => w.code)).toEqual(['room.overlap']);
  });
});

describe('moveVertex', () => {
  it('moves a corner of an L room', () => {
    const { plan, idx } = fresh();
    createRoom(plan, idx, 'L0', { points: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] });
    expect(moveVertex(plan, 'v4', 2.5, 2.5).ok).toBe(true);
    expect(plan.vertices.v4).toEqual([2.5, 2.5]);
    expect(validateRoom(plan, 'r1')).toEqual([]);
  });
  it('refuses a move that makes the outline cross itself, changing nothing', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4);
    const r = moveVertex(plan, 'v3', -2, 0); // drags a corner across the opposite side
    expect(!r.ok && r.issues.map((i) => i.code)).toContain('ring.selfCrossing');
    expect(plan.vertices.v3).toEqual([4, 4]);
  });
  it('refuses a move onto another vertex and an unknown vertex', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4);
    const a = moveVertex(plan, 'v2', 0.004, 0);
    expect(!a.ok && a.issues[0].code).toBe('vertex.tooClose');
    const b = moveVertex(plan, 'nope', 1, 1);
    expect(!b.ok && b.issues[0].code).toBe('vertex.notFound');
  });
});

describe('removeRoom', () => {
  it('deletes the room and its unused vertices but keeps shared ones', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4);
    createRoomFromSize(plan, idx, 'L0', 4, 4, [4, 0]); // shares the edge x = 4
    expect(Object.keys(plan.vertices)).toHaveLength(6);
    expect(removeRoom(plan, 'r1').ok).toBe(true);
    expect(plan.levels[0].rooms.map((r) => r.id)).toEqual(['r2']);
    expect(Object.keys(plan.vertices).sort()).toEqual(plan.levels[0].rooms[0].ring.slice().sort());
    expect(removeRoom(plan, 'r2').ok).toBe(true);
    expect(plan.vertices).toEqual({});
    const again = removeRoom(plan, 'r2');
    expect(!again.ok && again.issues[0].code).toBe('room.notFound');
  });
});
