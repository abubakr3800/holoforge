import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { addModelProp, createEmptyPlan, MAX_MODEL_BYTES } from '@holoforge/plan-kernel';
import { GlbImportError, fromDataUrl, readGlbBuffer, toDataUrl } from './glb';
import { addProps, preloadModels } from '../views/view3d/propsScene';

/** A tiny valid .glb: two triangles spanning 2 x 1 x 3 metres, placed at an offset so the centring is tested. */
function makeGlb(): ArrayBuffer {
  const pos = new Float32Array([5, 4, 5, 7, 4, 5, 5, 5, 5, 5, 4, 5, 5, 5, 5, 5, 4, 8]);
  const json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 6, type: 'VEC3', min: [5, 4, 5], max: [7, 5, 8] }],
    bufferViews: [{ buffer: 0, byteLength: pos.byteLength }], buffers: [{ byteLength: pos.byteLength }],
  });
  const j = new TextEncoder().encode(json + ' '.repeat((4 - (json.length % 4)) % 4));
  const total = 12 + 8 + j.length + 8 + pos.byteLength;
  const out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, j.length, true); dv.setUint32(16, 0x4e4f534a, true); u8.set(j, 20);
  dv.setUint32(20 + j.length, pos.byteLength, true); dv.setUint32(24 + j.length, 0x004e4942, true);
  u8.set(new Uint8Array(pos.buffer), 28 + j.length);
  return out;
}

describe('GLB import', () => {
  it('reads a .glb and measures it', async () => {
    const r = await readGlbBuffer('Chair.glb', makeGlb());
    expect(r.name).toBe('Chair');
    expect(r.size).toEqual([2, 1, 3]);
    expect(r.data.startsWith('data:model/gltf-binary;base64,')).toBe(true);
    expect(new Uint8Array(fromDataUrl(r.data))).toEqual(new Uint8Array(makeGlb()));
  });
  it('refuses files that are not a .glb or are too big', async () => {
    await expect(readGlbBuffer('a.glb', new TextEncoder().encode('{"asset":{"version":"2.0"}} padding padding').buffer as ArrayBuffer)).rejects.toMatchObject({ code: 'notGlb' });
    await expect(readGlbBuffer('a.glb', new ArrayBuffer(MAX_MODEL_BYTES + 1))).rejects.toMatchObject({ code: 'tooBig' });
    await expect(readGlbBuffer('a.glb', new ArrayBuffer(8))).rejects.toBeInstanceOf(GlbImportError);
  });
  it('places props centred on the floor, ghosts a reference shell and leaves it out of exports', async () => {
    const plan = createEmptyPlan(); const level = plan.levels[0];
    const glb = await readGlbBuffer('Chair.glb', makeGlb());
    expect(addModelProp(plan, level.id, glb, { position: [10, 0.5, 20], rotationY: 1, scale: 2 }).ok).toBe(true);
    expect(addModelProp(plan, level.id, glb, { reference: true }).ok).toBe(true);
    await preloadModels(plan);
    const group = new THREE.Group();
    addProps(group, plan, level, true, () => undefined);
    expect(group.children.map((c) => c.name)).toEqual(['prop-p1', 'prop-p2']);
    const first = group.getObjectByName('prop-p1')!;
    expect(first.position.toArray()).toEqual([10, 0.5, 20]);
    expect(first.scale.x).toBe(2);
    const box = new THREE.Box3().setFromObject(first.children[0]);
    expect([box.min.y, (box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 0, 0]);
    const ghostMat = (group.getObjectByName('prop-p2')!.getObjectByProperty('isMesh', true) as THREE.Mesh).material as THREE.Material;
    expect(ghostMat.transparent && ghostMat.opacity <= 0.35).toBe(true);
    const exported = new THREE.Group();
    addProps(exported, plan, level, false, () => undefined);
    expect(exported.children.map((c) => c.name)).toEqual(['prop-p1']);
  });
  it('round-trips bytes through a data URL', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 251);
    expect(new Uint8Array(fromDataUrl(toDataUrl(bytes)))).toEqual(bytes);
  });
});
