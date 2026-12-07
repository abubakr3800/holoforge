import { describe, expect, it } from 'vitest';
import { createEmptyPlan, roomRing } from '../src/plan';
import { VertexIndex } from '../src/graph';
import { createRoom, createRoomFromSize } from '../src/rooms';
import { divideRoom, moveRooms, resolveAttachments, setAttach, setWallThickness, translateRoom, detachRoom } from '../src/place';
import { bbox, signedArea } from '../src/geometry/polygon';

const fresh = () => { const plan = createEmptyPlan(); return { plan, idx: new VertexIndex(plan.vertices) }; };
const box = (plan: ReturnType<typeof createEmptyPlan>, id: string) => bbox(roomRing(plan, plan.levels[0].rooms.find((r) => r.id === id)!)!);

describe('translateRoom / moveRooms', () => {
  it('moves a room rigidly and leaves a corner-sharing neighbour where it is', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4);
    createRoomFromSize(plan, idx, 'L0', 4, 4, [4, 0]); // shares the edge x = 4 (vertices merged)
    expect(translateRoom(plan, 'r2', 0, 6).ok).toBe(true);
    expect(box(plan, 'r1')).toEqual({ minX: 0, minZ: 0, maxX: 4, maxZ: 4 });
    expect(box(plan, 'r2')).toEqual({ minX: 4, minZ: 6, maxX: 8, maxZ: 10 });
  });
  it('moving onto another room warns but works; unknown room is refused', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4); createRoomFromSize(plan, idx, 'L0', 4, 4, [10, 0]);
    const r = translateRoom(plan, 'r2', -8, 0);
    expect(r.ok && r.warnings.map((w) => w.code)).toEqual(['room.overlap']);
    const bad = translateRoom(plan, 'zz', 1, 1);
    expect(!bad.ok && bad.issues[0].code).toBe('room.notFound');
  });
});

describe('attach', () => {
  const setup = () => { const { plan, idx } = fresh(); createRoomFromSize(plan, idx, 'L0', 6, 4); createRoomFromSize(plan, idx, 'L0', 4, 3, [20, 20]); return plan; };
  it('right of the target, top edges aligned, exactly one wall (0.2 m) apart', () => {
    const plan = setup();
    expect(setAttach(plan, 'r2', { room: 'r1', side: 'right' }).ok).toBe(true);
    expect(box(plan, 'r2')).toEqual({ minX: 6.2, minZ: 0, maxX: 10.2, maxZ: 3 });
  });
  it('all sides and alignments', () => {
    const plan = setup();
    setAttach(plan, 'r2', { room: 'r1', side: 'bottom', align: 'center' });
    expect(box(plan, 'r2')).toEqual({ minX: 1, minZ: 4.2, maxX: 5, maxZ: 7.2 });
    setAttach(plan, 'r2', { side: 'left', align: 'end', room: 'r1' });
    expect(box(plan, 'r2')).toEqual({ minX: -4.2, minZ: 1, maxX: -0.2, maxZ: 4 });
    setAttach(plan, 'r2', { side: 'top', align: 'start', offset: 0.5, room: 'r1' });
    expect(box(plan, 'r2')).toEqual({ minX: 0.5, minZ: -3.2, maxX: 4.5, maxZ: -0.2 });
  });
  it('the gap follows wall thickness; a fixed gap does not', () => {
    const plan = setup();
    setAttach(plan, 'r2', { room: 'r1', side: 'right' });
    expect(setWallThickness(plan, 0.4).ok).toBe(true);
    expect(box(plan, 'r2').minX).toBe(6.4);
    setAttach(plan, 'r2', { room: 'r1', gap: 0.1 });
    setWallThickness(plan, 0.3);
    expect(box(plan, 'r2').minX).toBe(6.1);
  });
  it('moving the target moves the attached room; chains settle in one pass', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4); createRoomFromSize(plan, idx, 'L0', 4, 4, [50, 0]); createRoomFromSize(plan, idx, 'L0', 4, 4, [90, 0]);
    setAttach(plan, 'r3', { room: 'r2', side: 'right' }); setAttach(plan, 'r2', { room: 'r1', side: 'right' });
    moveRooms(plan, ['r1'], 0, 10);
    expect(box(plan, 'r2')).toMatchObject({ minX: 4.2, minZ: 10 });
    expect(box(plan, 'r3')).toMatchObject({ minX: 8.4, minZ: 10 });
  });
  it('moving an attached room by hand detaches it; detach keeps its place', () => {
    const plan = setup();
    setAttach(plan, 'r2', { room: 'r1', side: 'right' });
    moveRooms(plan, ['r2'], 0, 5);
    expect(plan.levels[0].rooms[1].attach).toBeNull();
    expect(box(plan, 'r2').minZ).toBe(5);
    setAttach(plan, 'r2', { room: 'r1' }); detachRoom(plan, 'r2');
    expect(plan.levels[0].rooms[1].attach).toBeNull();
  });
  it('refuses a loop and an unknown target, changing nothing', () => {
    const plan = setup();
    setAttach(plan, 'r2', { room: 'r1' });
    const loop = setAttach(plan, 'r1', { room: 'r2' });
    expect(!loop.ok && loop.issues[0].code).toBe('room.attachLoop');
    expect(plan.levels[0].rooms[0].attach).toBeNull();
    const self = setAttach(plan, 'r1', { room: 'r1' });
    expect(!self.ok && self.issues[0].code).toBe('room.attachLoop');
    const none = setAttach(plan, 'r1', { room: 'nope' });
    expect(!none.ok && none.issues[0].code).toBe('room.notFound');
  });
  it('resolveAttachments is idempotent', () => {
    const plan = setup(); setAttach(plan, 'r2', { room: 'r1' });
    const before = JSON.stringify(plan); resolveAttachments(plan, 'L0');
    expect(JSON.stringify(plan)).toBe(before);
  });
});

describe('divideRoom', () => {
  it('splits 10 x 4 at x = 6 into 5.9 and 3.9 wide rooms one wall apart', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 10, 4, [0, 0], { name: { en: 'Hall', ar: 'قاعة' }, height: 2.8 });
    const r = divideRoom(plan, idx, 'r1', 'x', 6);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(plan.levels[0].rooms.map((x) => x.id)).toEqual(r.rooms);
    const [a, b] = r.rooms.map((id) => box(plan, id));
    expect(a).toMatchObject({ minX: 0, maxX: 5.9, minZ: 0, maxZ: 4 });
    expect(b).toMatchObject({ minX: 6.1, maxX: 10, minZ: 0, maxZ: 4 });
    expect(plan.levels[0].rooms.map((x) => x.name.en)).toEqual(['Hall 1', 'Hall 2']);
    expect(plan.levels[0].rooms.every((x) => x.height === 2.8)).toBe(true);
    expect(r.warnings).toEqual([]);
  });
  it('horizontal cut of an L room at z = 3 gives 2 rooms and no leftover vertices', () => {
    const { plan, idx } = fresh();
    createRoom(plan, idx, 'L0', { points: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] });
    const r = divideRoom(plan, idx, 'r1', 'z', 3);
    expect(r.ok && r.rooms.length).toBe(2);
    const used = new Set(plan.levels[0].rooms.flatMap((x) => x.ring));
    expect(Object.keys(plan.vertices).every((v) => used.has(v))).toBe(true);
    const total = plan.levels[0].rooms.reduce((s, x) => s + signedArea(roomRing(plan, x)!), 0);
    expect(total).toBeCloseTo(12 - 0.2 * 2, 6); // the wall removes 0.2 m x 2 m of floor (the cut crosses the 2 m wide arm)
  });
  it('a line outside the room is refused and nothing changes', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 4);
    const before = JSON.stringify(plan);
    const r = divideRoom(plan, idx, 'r1', 'x', 9);
    expect(!r.ok && r.issues[0].code).toBe('room.divideMiss');
    expect(JSON.stringify(plan)).toBe(before);
  });
  it('a concave cut that makes three pieces creates three rooms', () => {
    const { plan, idx } = fresh();
    createRoom(plan, idx, 'L0', { points: [[0, 0], [6, 0], [6, 4], [4, 4], [4, 1], [2, 1], [2, 4], [0, 4]] }); // a "pi" shape
    const r = divideRoom(plan, idx, 'r1', 'z', 2.5);
    expect(r.ok && r.rooms.length).toBe(3); // the bar above, and the two legs below
  });
});
