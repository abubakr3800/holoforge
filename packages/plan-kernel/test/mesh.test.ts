import { describe, expect, it } from 'vitest';
import { createEmptyPlan } from '../src/plan';
import { VertexIndex } from '../src/graph';
import { createRoom, createRoomFromSize } from '../src/rooms';
import { buildLevelMeshes, meshArea, type MeshData } from '../src/mesh';

const build = (fn: (plan: ReturnType<typeof createEmptyPlan>, idx: VertexIndex) => void) => {
  const plan = createEmptyPlan(); fn(plan, new VertexIndex(plan.vertices));
  return { plan, meshes: buildLevelMeshes(plan, plan.levels[0]) };
};
/** Every triangle must face the way its stored normal says (otherwise it would be invisible from outside). */
function facesMatchNormals(m: MeshData): boolean {
  const p = m.positions;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, c = m.indices[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const d = (uy * vz - uz * vy) * m.normals[a] + (uz * vx - ux * vz) * m.normals[a + 1] + (ux * vy - uy * vx) * m.normals[a + 2];
    if (d <= 0) return false;
  }
  return true;
}

describe('buildLevelMeshes: one 4 x 3 room', () => {
  const { meshes } = build((p, i) => { createRoomFromSize(p, i, 'L0', 4, 3); });
  it('floor and ceiling are the room area', () => {
    expect(meshArea(meshes.floor)).toBeCloseTo(12, 9);
    expect(meshArea(meshes.ceiling)).toBeCloseTo(12, 9);
  });
  it('walls = top cap + inner faces + outer faces', () => {
    const t = 0.2, h = 3.0; // level 3.2 - slab 0.2
    const cap = (4 + 2 * t) * (3 + 2 * t) - 12, inner = 14 * h, outer = 2 * (4.4 + 3.4) * h;
    expect(meshArea(meshes.wall)).toBeCloseTo(cap + inner + outer, 6);
  });
  it('slab = underside of the footprint + its outer edge', () => {
    expect(meshArea(meshes.slab)).toBeCloseTo(4.4 * 3.4 + 2 * 7.8 * 0.2, 6);
  });
  it('every triangle faces its normal and normals have length 1', () => {
    for (const m of Object.values(meshes)) {
      expect(facesMatchNormals(m)).toBe(true);
      for (let i = 0; i < m.normals.length; i += 3) expect(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2])).toBeCloseTo(1, 9);
    }
  });
  it('the ceiling follows the room height, not the level height', () => {
    const { meshes: m } = build((p, i) => { createRoomFromSize(p, i, 'L0', 4, 3, [0, 0], { height: 2.5 }); });
    const ys = new Set(m.ceiling.positions.filter((_, k) => k % 3 === 1));
    expect([...ys]).toEqual([2.5]);
  });
});

describe('buildLevelMeshes: several and concave rooms', () => {
  it('an L room: floor area 12, wall side faces use the right normals (horizontal)', () => {
    const { meshes } = build((p, i) => { createRoom(p, i, 'L0', { points: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] }); });
    expect(meshArea(meshes.floor)).toBeCloseTo(12, 9);
    expect(facesMatchNormals(meshes.wall)).toBe(true);
  });
  it('rooms and walls add up: two rooms 0.2 apart', () => {
    const { meshes } = build((p, i) => { createRoomFromSize(p, i, 'L0', 4, 3); createRoomFromSize(p, i, 'L0', 3, 3, [4.2, 0]); });
    expect(meshArea(meshes.floor)).toBeCloseTo(21, 9);
    expect(facesMatchNormals(meshes.wall)).toBe(true);
  });
  it('an empty level gives empty meshes', () => {
    const { meshes } = build(() => undefined);
    for (const m of Object.values(meshes)) expect(m.indices).toHaveLength(0);
  });
});
