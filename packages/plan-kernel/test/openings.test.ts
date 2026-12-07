import { describe, expect, it } from 'vitest';
import { createEmptyPlan } from '../src/plan';
import { VertexIndex } from '../src/graph';
import { createRoomFromSize } from '../src/rooms';
import { addOpening, removeOpening, updateOpening } from '../src/openings';
import { moveVertex, removeRoom, setRoomSize } from '../src/edit';
import { moveRooms, divideRoom } from '../src/place';
import { buildLevelMeshes, meshArea, type MeshData } from '../src/mesh';

const fresh = () => { const plan = createEmptyPlan(); const idx = new VertexIndex(plan.vertices); createRoomFromSize(plan, idx, 'L0', 4, 3); return { plan, idx }; };
const codes = (r: { ok: boolean; issues?: { code: string }[] }) => (r.ok ? [] : r.issues!.map((i) => i.code));

describe('addOpening / validation (INV4)', () => {
  it('a door is centred on the edge with sensible defaults', () => {
    const { plan } = fresh();
    const r = addOpening(plan, 'r1', 0, { type: 'door' }); // edge 0 runs along the top, 4 m long
    expect(r.ok && r.opening).toMatchObject({ id: 'o1', type: 'door', room: 'r1', offset: 1.55, width: 0.9, height: 2.1, sill: 0, hinge: 'start', swing: 'in', locked: false });
    expect(plan.levels[0].openings).toHaveLength(1);
  });
  it('a window has a sill', () => {
    const { plan } = fresh();
    const r = addOpening(plan, 'r1', 1, { type: 'window' });
    expect(r.ok && [r.opening.width, r.opening.height, r.opening.sill]).toEqual([1.2, 1.2, 0.9]);
  });
  it('refuses openings that do not fit, changing nothing', () => {
    const { plan } = fresh();
    expect(codes(addOpening(plan, 'r1', 0, { type: 'door', width: 5 }))).toEqual(['opening.outOfEdge']);
    expect(codes(addOpening(plan, 'r1', 0, { type: 'door', offset: 3.5 }))).toEqual(['opening.outOfEdge']);
    expect(codes(addOpening(plan, 'r1', 0, { type: 'door', height: 2.96 }))).toEqual(['opening.tooTall']);
    expect(codes(addOpening(plan, 'r1', 0, { type: 'door', width: 0.1 }))).toEqual(['opening.badSize']);
    expect(codes(addOpening(plan, 'r1', 9, { type: 'door' }))).toEqual(['opening.edgeMissing']);
    expect(codes(addOpening(plan, 'zz', 0, { type: 'door' }))).toEqual(['room.notFound']);
    expect(plan.levels[0].openings).toHaveLength(0);
  });
  it('two openings on one edge may not overlap, but may sit side by side with a gap', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door', offset: 0.5 });
    expect(codes(addOpening(plan, 'r1', 0, { type: 'window', offset: 1.0 }))).toEqual(['opening.overlap']);
    expect(addOpening(plan, 'r1', 0, { type: 'window', offset: 1.5 }).ok).toBe(true);
  });
});

describe('updateOpening / removeOpening: every dimension editable', () => {
  it('changes width, height, sill, offset, hinge, swing, thickness, lock', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door' });
    const r = updateOpening(plan, 'o1', { width: 1.2, height: 2.4, sill: 0.1, offset: 0.4, hinge: 'end', swing: 'out', leafThickness: 0.08, locked: true });
    expect(r.ok && r.opening).toMatchObject({ width: 1.2, height: 2.4, sill: 0.1, offset: 0.4, hinge: 'end', swing: 'out', leafThickness: 0.08, locked: true });
  });
  it('refuses a bad edit and keeps the old values', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door' });
    expect(codes(updateOpening(plan, 'o1', { width: 9 }))).toEqual(['opening.outOfEdge']);
    expect(plan.levels[0].openings[0].width).toBe(0.9);
    expect(codes(updateOpening(plan, 'nope', {}))).toEqual(['opening.notFound']);
  });
  it('removes', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door' });
    expect(removeOpening(plan, 'o1').ok).toBe(true);
    expect(plan.levels[0].openings).toEqual([]);
    expect(codes(removeOpening(plan, 'o1'))).toEqual(['opening.notFound']);
  });
});

describe('openings follow room edits', () => {
  it('shrinking the wall under a door is refused; growing it is fine', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door', offset: 2.5 }); // spans 2.5..3.4 of the 4 m edge
    expect(codes(setRoomSize(plan, 'r1', 3, 3))).toEqual(['opening.outOfEdge']);
    expect(plan.vertices.v2).toEqual([4, 0]);
    expect(setRoomSize(plan, 'r1', 6, 3).ok).toBe(true);
  });
  it('moving a corner that stays clear of the door works', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door', offset: 0.5 });
    expect(moveVertex(plan, 'v3', 4, 5).ok).toBe(true);
  });
  it('moving a room keeps its openings, even when it shared corners with a neighbour', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 4, 3, [4, 0]); // shares the edge x = 4
    addOpening(plan, 'r2', 0, { type: 'door' });
    expect(moveRooms(plan, ['r2'], 0, 10).ok).toBe(true);
    expect(buildLevelMeshes(plan, plan.levels[0]).door.indices.length).toBeGreaterThan(0);
    const o = plan.levels[0].openings[0];
    const room = plan.levels[0].rooms[1];
    expect(room.ring).toContain(o.edge[0]); expect(room.ring).toContain(o.edge[1]);
  });
  it('deleting or dividing a room removes its openings (dividing says so)', () => {
    const { plan, idx } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door' });
    const r = divideRoom(plan, idx, 'r1', 'x', 2);
    expect(r.ok && r.warnings.map((w) => w.code)).toContain('opening.dropped');
    expect(plan.levels[0].openings).toEqual([]);
    addOpening(plan, plan.levels[0].rooms[0].id, 0, { type: 'window', width: 1 });
    removeRoom(plan, plan.levels[0].rooms[0].id);
    expect(plan.levels[0].openings).toEqual([]);
  });
});

function facesMatchNormals(m: MeshData): boolean {
  const p = m.positions;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, c = m.indices[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    if ((uy * vz - uz * vy) * m.normals[a] + (uz * vx - ux * vz) * m.normals[a + 1] + (ux * vy - uy * vx) * m.normals[a + 2] <= 0) return false;
  }
  return true;
}

describe('wall meshes with openings', () => {
  const plain = () => { const { plan } = fresh(); return meshArea(buildLevelMeshes(plan, plan.levels[0]).wall); };
  it('a 0.9 x 2.1 door in an exterior wall: two faces lose 1.89 each, the tunnel adds 1.02', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door' });
    expect(meshArea(buildLevelMeshes(plan, plan.levels[0]).wall)).toBeCloseTo(plain() - 2 * 0.9 * 2.1 + (2 * 0.2 * 2.1 + 0.9 * 0.2), 6);
  });
  it('a raised window adds a sill face too', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'window' });
    expect(meshArea(buildLevelMeshes(plan, plan.levels[0]).wall)).toBeCloseTo(plain() - 2 * 1.2 * 1.2 + (2 * 0.2 * 1.2 + 2 * 1.2 * 0.2), 6);
  });
  it('in a shared wall (two rooms 0.2 apart) both faces are cut and the tunnel is 0.2 deep', () => {
    const { plan, idx } = fresh();
    createRoomFromSize(plan, idx, 'L0', 3, 3, [4.2, 0]);
    const base = meshArea(buildLevelMeshes(plan, plan.levels[0]).wall);
    addOpening(plan, 'r1', 1, { type: 'door' }); // r1's right edge faces r2
    expect(meshArea(buildLevelMeshes(plan, plan.levels[0]).wall)).toBeCloseTo(base - 2 * 0.9 * 2.1 + (2 * 0.2 * 2.1 + 0.9 * 0.2), 6);
  });
  it('a door leaf, window frame and glass appear; every triangle faces its normal', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door' }); addOpening(plan, 'r1', 1, { type: 'window' });
    const m = buildLevelMeshes(plan, plan.levels[0]);
    expect(m.door.indices.length).toBe(36); expect(m.frame.indices.length).toBe(4 * 36); expect(m.glass.indices.length).toBe(36);
    for (const part of Object.values(m)) expect(facesMatchNormals(part)).toBe(true);
    const leaf = 0.89 * 2.085, th = 0.05; // leaf box: 2 big faces + 4 edges
    expect(meshArea(m.door)).toBeCloseTo(2 * leaf + 2 * 2.085 * th + 2 * 0.89 * th, 6);
  });
  it('two openings on one wall and an opening at the very edge of its span still give valid meshes', () => {
    const { plan } = fresh();
    addOpening(plan, 'r1', 0, { type: 'door', offset: 0 }); addOpening(plan, 'r1', 0, { type: 'window', offset: 2 });
    expect(facesMatchNormals(buildLevelMeshes(plan, plan.levels[0]).wall)).toBe(true);
  });
});
