import { describe, expect, it } from 'vitest';
import { createEmptyPlan } from '../src/plan';
import { VertexIndex } from '../src/graph';
import { createRoomFromSize } from '../src/rooms';
import { setExteriorFinish, setFinish } from '../src/materials';
import { buildLevelMeshes, meshArea } from '../src/mesh';
import { removeRoom } from '../src/edit';

const two = () => { const plan = createEmptyPlan(); const idx = new VertexIndex(plan.vertices); createRoomFromSize(plan, idx, 'L0', 4, 3); createRoomFromSize(plan, idx, 'L0', 3, 3, [4.2, 0]); return plan; };
const codes = (r: { ok: boolean; issues?: { code: string }[] }) => (r.ok ? [] : r.issues!.map((i) => i.code));

describe('setFinish / setExteriorFinish', () => {
  it('creates a material with the preset defaults and assigns it', () => {
    const plan = two();
    expect(setFinish(plan, ['r1'], 'floor', { texture: 'wood', color: '#c8a070' }).ok).toBe(true);
    expect(plan.levels[0].rooms[0].finish).toEqual({ floor: 'm1' });
    expect(plan.materials?.m1).toMatchObject({ texture: 'wood', color: '#c8a070', size: 1.2, roughness: 0.9 });
  });
  it('editing again changes the same material; several rooms can share it', () => {
    const plan = two();
    setFinish(plan, ['r1'], 'floor', { texture: 'tiles' });
    setFinish(plan, ['r1', 'r2'], 'floor', { size: 0.3 });
    expect(Object.keys(plan.materials!)).toEqual(['m1']);
    expect(plan.levels[0].rooms.map((r) => r.finish?.floor)).toEqual(['m1', 'm1']);
    expect(plan.materials!.m1.size).toBe(0.3);
  });
  it('clearing removes the finish and the unused material', () => {
    const plan = two();
    setFinish(plan, ['r1'], 'wall', { texture: 'brick' });
    setFinish(plan, ['r1'], 'wall', null);
    expect(plan.levels[0].rooms[0].finish).toBeUndefined();
    expect(plan.materials).toBeUndefined();
  });
  it('refuses bad values and an unknown room, changing nothing', () => {
    const plan = two();
    expect(codes(setFinish(plan, ['r1'], 'floor', { color: 'red' }))).toEqual(['material.badValue']);
    expect(codes(setFinish(plan, ['r1'], 'floor', { size: 0.01 }))).toEqual(['material.badValue']);
    expect(codes(setFinish(plan, ['r1'], 'floor', { texture: 'lava' }))).toEqual(['material.badValue']);
    expect(codes(setFinish(plan, ['r1'], 'floor', { texture: 'image' }))).toEqual(['material.badImage']);
    expect(codes(setFinish(plan, ['zz'], 'floor', { texture: 'wood' }))).toEqual(['room.notFound']);
    expect(plan.materials).toBeUndefined();
    expect(setFinish(plan, ['r1'], 'floor', { texture: 'image', image: 'data:image/png;base64,AAAA' }).ok).toBe(true);
  });
  it('exterior finish works and clears', () => {
    const plan = two();
    expect(setExteriorFinish(plan, { texture: 'concrete' }).ok).toBe(true);
    expect(plan.exteriorWall).toBe('m1');
    setExteriorFinish(plan, null);
    expect(plan.exteriorWall).toBeUndefined(); expect(plan.materials).toBeUndefined();
  });
});

describe('meshes follow the finishes', () => {
  it('without finishes the default meshes hold everything and UVs are in metres', () => {
    const plan = two();
    const m = buildLevelMeshes(plan, plan.levels[0]);
    expect(Object.keys(m).sort()).toEqual(['ceiling', 'door', 'floor', 'frame', 'glass', 'slab', 'stairs', 'wall']);
    expect(m.floor.uvs).toHaveLength(m.floor.positions.length / 3 * 2);
    // a floor vertex at plan (4, 3): uv = (4, 3)
    const i = m.floor.positions.findIndex((v, k) => k % 3 === 0 && v === 4 && m.floor.positions[k + 2] === 3);
    expect([m.floor.uvs[(i / 3) * 2], m.floor.uvs[(i / 3) * 2 + 1]]).toEqual([4, 3]);
  });
  it('a floor and a ceiling with a material move to their own meshes; total area is unchanged', () => {
    const plan = two();
    const before = buildLevelMeshes(plan, plan.levels[0]);
    setFinish(plan, ['r1'], 'floor', { texture: 'wood' }); setFinish(plan, ['r2'], 'ceiling', { texture: 'plaster' });
    const m = buildLevelMeshes(plan, plan.levels[0]);
    expect(meshArea(m['floor@m1'])).toBeCloseTo(12, 9);
    expect(meshArea(m.floor)).toBeCloseTo(9, 9);
    expect(meshArea(m['ceiling@m2'])).toBeCloseTo(9, 9);
    expect(meshArea(m.floor) + meshArea(m['floor@m1'])).toBeCloseTo(meshArea(before.floor), 9);
  });
  it('wall finishes split the inner faces by room and the outside by the exterior finish', () => {
    const plan = two();
    const total = meshArea(buildLevelMeshes(plan, plan.levels[0]).wall);
    setFinish(plan, ['r1'], 'wall', { texture: 'brick' }); setExteriorFinish(plan, { texture: 'concrete' });
    const m = buildLevelMeshes(plan, plan.levels[0]);
    const h = 3.0;
    expect(meshArea(m['wall@m1'])).toBeCloseTo(2 * (4 + 3) * h, 6);                 // r1's inner faces: perimeter 14 x 3 m
    expect(meshArea(m['wall@m2'])).toBeCloseTo(2 * (7.6 + 3.4) * h, 6);             // outside: perimeter of the 7.6 x 3.4 footprint
    expect(meshArea(m.wall) + meshArea(m['wall@m1']) + meshArea(m['wall@m2'])).toBeCloseTo(total, 6);
  });
  it('a vertical face has uvs along the wall and up', () => {
    const plan = two(); setFinish(plan, ['r1'], 'wall', { texture: 'brick' });
    const m = buildLevelMeshes(plan, plan.levels[0])['wall@m1'];
    const vs = m.uvs.filter((_, k) => k % 2 === 1);
    expect(Math.min(...vs)).toBe(0); expect(Math.max(...vs)).toBeCloseTo(3, 9);
  });
  it('removing a room keeps the plan valid; its unused material is collected on the next finish change', () => {
    const plan = two(); setFinish(plan, ['r1'], 'floor', { texture: 'wood' });
    removeRoom(plan, 'r1');
    expect(buildLevelMeshes(plan, plan.levels[0]).floor.indices.length).toBeGreaterThan(0);
    setFinish(plan, ['r2'], 'floor', null);
    expect(plan.materials).toBeUndefined();
  });
});
