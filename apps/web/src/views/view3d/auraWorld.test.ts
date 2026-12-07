import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import sample from '../../import/fixtures/aura-lab-default-project.json';
import { buildAuraWorld } from './auraWorld';

// The scene paints its textures on canvases; node has none, so give it one that accepts every drawing call.
const quiet = (): unknown => new Proxy(function () { /* no-op */ }, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : quiet()), apply: () => quiet(), set: () => true });
beforeAll(() => { (globalThis as unknown as { document: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => quiet() }) }; });

describe('aura world (the lab building)', () => {
  it('builds the facade, street and landscape at the lab size', () => {
    const g = buildAuraWorld(sample as Record<string, unknown>);
    let meshes = 0; g.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
    expect(meshes).toBeGreaterThan(500);
    const names = new Set<string>(); g.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m?.name) names.add(m.name); });
    const box = new THREE.Box3().setFromObject(g.children[0]); // the building group
    expect(box.max.x - box.min.x).toBeGreaterThan(43);
    expect(box.max.x - box.min.x).toBeLessThan(60);
    expect(box.max.y).toBeGreaterThan(12);
  });
  it('follows the project: dimensions and materials', () => {
    const tall = buildAuraWorld({ ...sample, dim: { ...sample.dim, hu: 10 }, mat: { ...sample.mat, corten: { ...sample.mat.corten, c: '#00ff00' } } });
    const base = buildAuraWorld(sample as Record<string, unknown>);
    expect(new THREE.Box3().setFromObject(tall.children[0]).max.y).toBeGreaterThan(new THREE.Box3().setFromObject(base.children[0]).max.y + 2);
    let green = false; tall.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m?.color && m.color.g > 0.9 && m.color.r < 0.1) green = true; });
    expect(green).toBe(true);
  });
});
