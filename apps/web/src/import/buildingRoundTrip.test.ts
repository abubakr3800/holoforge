import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { addLevelAbove, analyzeBuilding, createEmptyPlan, roomRing, signedArea, importBuilding } from '@holoforge/plan-kernel';
import { buildDemo } from '../demo';
import { buildLevelGroup } from '../views/view3d/sceneBuilder';
import { collectTriangles } from './buildingFromGlb';

const PALETTE = { floor: '#8a8a8a', wall: '#f2f2f2', ceiling: '#e0e0e0', slab: '#777777', door: '#9c6b3f', frame: '#e8e8e8', glass: '#a9d3e8' };

/** Holoforge's own export, read back: the same stacking the GLB export uses. */
describe('building import round trip', () => {
  it('reads back the levels and rooms of a plan that was exported as meshes', () => {
    const plan = createEmptyPlan();
    buildDemo(plan);
    const added = addLevelAbove(plan, { copyFootprint: true });
    expect(added.ok).toBe(true);
    const scene = new THREE.Scene();
    let y = 0;
    for (const level of plan.levels) {
      const g = buildLevelGroup(plan, level, PALETTE);
      g.position.y = y; y += level.height;
      scene.add(g);
    }
    const analysis = analyzeBuilding(collectTriangles(scene));
    expect(analysis.warnings.filter((w) => w.code !== 'building.holesDropped')).toEqual([]);
    expect(analysis.levels.map((l) => l.rooms.length)).toEqual(plan.levels.map((l) => l.rooms.length));
    expect(analysis.levels.map((l) => l.height)).toEqual(plan.levels.map((l) => l.height));
    expect(analysis.wallThickness).toBeCloseTo(plan.wallThickness, 2);
    const area = (rings: readonly (readonly [number, number][])[]) => rings.reduce((s, r) => s + signedArea(r), 0);
    const original = plan.levels.map((l) => area(l.rooms.map((r) => roomRing(plan, r)!)));
    analysis.levels.forEach((l, i) => expect(area(l.rooms)).toBeCloseTo(original[i], 1));
    const rebuilt = createEmptyPlan();
    const r = importBuilding(rebuilt, analysis);
    expect(r).toMatchObject({ levels: 2, skipped: 0 });
  });
});
