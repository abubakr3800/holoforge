import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { collectTriangles } from './buildingFromGlb';
import { analyzeBuilding } from '@holoforge/plan-kernel';

const mesh = (w: number, h: number, d: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
  m.position.set(x, y, z);
  return m;
};

describe('reading a building from three.js meshes', () => {
  it('finds one level with its room in a box-built shell, whatever the group transforms', () => {
    const shell = new THREE.Group();
    shell.add(mesh(6, 0.2, 4, 3, -0.1, 2));                                                // floor, top at y = 0
    for (const [w, d, x, z] of [[0.2, 4.4, -0.1, 2], [0.2, 4.4, 6.1, 2], [6, 0.2, 3, -0.1], [6, 0.2, 3, 4.1]] as const) shell.add(mesh(w, 3, d, x, 1.5, z));
    shell.add(mesh(6.4, 0.2, 4.4, 3, 3.1, 2));                                              // roof, underside at 3.0
    const scene = new THREE.Group();
    scene.position.set(100, 0, -50);                                                        // moved as a whole
    scene.add(shell);
    const a = analyzeBuilding(collectTriangles(scene));
    expect(a.levels).toHaveLength(1);
    expect(a.levels[0].height).toBeCloseTo(3.2, 3);
    expect(a.levels[0].rooms).toHaveLength(1);
    const xs = a.levels[0].rooms[0].map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(100, 2);
    expect(Math.max(...xs)).toBeCloseTo(106, 2);
  });
});
