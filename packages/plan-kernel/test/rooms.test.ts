import { describe, expect, it } from 'vitest';
import { createRoom, createRoomFromSize, roomFromCoords, roomFromSize, validateRoom } from '../src/rooms';
import { VertexIndex } from '../src/graph';
import { createEmptyPlan, roomRing } from '../src/plan';
import { signedArea } from '../src/geometry/polygon';
import type { Vec2 } from '../src/model';

const fresh = () => { const plan = createEmptyPlan(); return { plan, idx: new VertexIndex(plan.vertices) }; };

describe('room from size', () => {
  it('6 x 4 gives a 24 m² counter-clockwise room with default height 3.0', () => {
    const { plan, idx } = fresh();
    const r = createRoomFromSize(plan, idx, 'L0', 6, 4);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.room.id).toBe('r1');
    expect(r.room.height).toBe(3);
    expect(r.room.name).toEqual({ en: 'Room 1', ar: 'غرفة 1' });
    expect(signedArea(roomRing(plan, r.room)!)).toBe(24);
    expect(validateRoom(plan, 'r1')).toEqual([]);
  });
  it('keeps a name and a custom height', () => {
    const { plan, idx } = fresh();
    const r = createRoomFromSize(plan, idx, 'L0', 3, 3, [0, 0], { name: { en: 'Office', ar: 'مكتب' }, height: 2.7 });
    expect(r.ok && r.room.name.ar).toBe('مكتب');
    expect(r.ok && r.room.height).toBe(2.7);
  });
  it('rejects zero or negative sizes', () => {
    const { plan, idx } = fresh();
    for (const [w, d] of [[0, 4], [4, -1]]) {
      const r = createRoomFromSize(plan, idx, 'L0', w, d);
      expect(!r.ok && r.issues[0].code).toBe('room.badSize');
    }
  });
  it('rounds typed values to the millimetre', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 6.00004, 4.0004);
    expect(plan.vertices.v3).toEqual([6, 4]);
  });
});

describe('room from coordinates', () => {
  it('turns a clockwise outline counter-clockwise and drops a repeated closing point', () => {
    const cw: Vec2[] = [[0, 0], [0, 4], [6, 4], [6, 0], [0, 0]];
    const pts = roomFromCoords(cw);
    expect(pts).toHaveLength(4);
    expect(signedArea(pts)).toBe(24);
  });
  it('accepts an L-shaped room', () => {
    const { plan, idx } = fresh();
    const r = createRoom(plan, idx, 'L0', { points: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] });
    expect(r.ok).toBe(true);
    expect(validateRoom(plan, 'r1')).toEqual([]);
  });
  it.each([
    ['too few corners', [[0, 0], [1, 0]], 'ring.tooFewPoints'],
    ['a bow-tie', [[0, 0], [4, 4], [4, 0], [0, 4]], 'ring.selfCrossing'],
    ['two corners on top of each other', [[0, 0], [0.004, 0], [4, 4], [0, 4]], 'ring.zeroEdge'],
    ['no area', [[0, 0], [2, 0], [4, 0]], 'ring.zeroArea'],
    ['non-neighbouring corners within 1 cm', [[0, 0], [4, 0], [4, 4], [0.005, 0.005], [0, 4], [-3, 2]], 'ring.duplicateVertex'],
  ] as [string, Vec2[], string][])('rejects %s and writes nothing', (_n, points, code) => {
    const { plan, idx } = fresh();
    const r = createRoom(plan, idx, 'L0', { points });
    expect(!r.ok && r.issues.map((i) => i.code)).toContain(code);
    expect(plan.levels[0].rooms).toHaveLength(0);
    expect(Object.keys(plan.vertices)).toHaveLength(0);
  });
  it('rejects an unknown level and a bad height', () => {
    const { plan, idx } = fresh();
    expect(createRoomFromSize(plan, idx, 'L9', 3, 3)).toMatchObject({ ok: false });
    const r = createRoomFromSize(plan, idx, 'L0', 3, 3, [0, 0], { height: 0 });
    expect(!r.ok && r.issues[0].code).toBe('room.badHeight');
  });
});

describe('several rooms on one level', () => {
  it('numbers rooms and shares a corner that lands within 1 cm', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 3);
    const b = createRoomFromSize(plan, idx, 'L0', 3, 3, [4.2, 0]);
    expect(b.ok && b.room.id).toBe('r2');
    const c = createRoomFromSize(plan, idx, 'L0', 3, 3, [4.2, 3.005]);
    expect(c.ok && c.room.ring[0]).toBe(b.ok && b.room.ring[3]);
  });
  it('rooms side by side with a 0.2 m wall gap give no warnings', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 3);
    const b = createRoomFromSize(plan, idx, 'L0', 3, 3, [4.2, 0]);
    expect(b.ok && b.warnings).toEqual([]);
  });
  it('rooms sharing an edge exactly are touching, not overlapping', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 3);
    const b = createRoomFromSize(plan, idx, 'L0', 3, 3, [4, 0]);
    expect(b.ok && b.warnings).toEqual([]);
  });
  it('an overlap is a warning with the shared area, and the room is still created', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4);
    const b = createRoomFromSize(plan, idx, 'L0', 4, 4, [2, 2]);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.warnings).toHaveLength(1);
    expect(b.warnings[0]).toMatchObject({ code: 'room.overlap', severity: 'warning', params: { room: 'r1', area: 4 } });
    expect(validateRoom(plan, 'r2').map((i) => i.code)).toEqual(['room.overlap']);
  });
});

describe('validateRoom on a damaged plan', () => {
  it('reports a clockwise ring, a missing vertex and an unknown room', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 3);
    plan.levels[0].rooms[0].ring.reverse();
    expect(validateRoom(plan, 'r1').map((i) => i.code)).toEqual(['ring.clockwise']);
    delete plan.vertices.v2;
    expect(validateRoom(plan, 'r1').map((i) => i.code)).toEqual(['ring.missingVertex']);
    expect(validateRoom(plan, 'nope').map((i) => i.code)).toEqual(['room.notFound']);
  });
  it('roomFromSize is counter-clockwise from any origin', () => expect(signedArea(roomFromSize(2, 5, [10, -3]))).toBe(10));
});

describe('plan is plain JSON', () => {
  it('survives a JSON round trip and matches the documented shape', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 6, 4, [0, 0], { name: { en: 'Office' } });
    const copy = JSON.parse(JSON.stringify(plan));
    expect(copy).toEqual(plan);
    expect(copy.schema).toBe('holoforge.environment/1');
    expect(copy.vertices).toEqual({ v1: [0, 0], v2: [6, 0], v3: [6, 4], v4: [0, 4] });
    expect(copy.levels[0].rooms[0].ring).toEqual(['v1', 'v2', 'v3', 'v4']);
  });
});
