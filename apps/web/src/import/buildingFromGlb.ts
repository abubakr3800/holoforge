/**
 * "Import GLB as building": reads every triangle of a .glb in world metres and lets the kernel find levels and rooms in it.
 * Unlike a model prop, nothing from the file is stored in the plan, so the file can be much larger than a prop (it is only read).
 */
import * as THREE from 'three';
import { analyzeBuilding, MAX_TRIANGLES, type BuildingAnalysis } from '@holoforge/plan-kernel';
import { GlbImportError, parseGlb } from './glb';

/** The biggest file read for a building (it is read, not stored in the plan). */
export const MAX_BUILDING_BYTES = 64 * 1024 * 1024;

/** Every mesh triangle as x, y, z x 3 in world space. Skinned and instanced meshes are read in their rest pose. */
export function collectTriangles(root: THREE.Object3D): Float32Array {
  root.updateWorldMatrix(true, true);
  const chunks: Float32Array[] = [];
  let total = 0;
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    const index = mesh.geometry.getIndex();
    const n = index ? index.count : pos.count;
    if (n < 3) return;
    const usable = n - (n % 3);
    const out = new Float32Array(usable * 3);
    for (let i = 0; i < usable; i++) {
      v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    total += out.length / 9;
    if (total > MAX_TRIANGLES) throw new GlbImportError('tooBig', `The model has more than ${MAX_TRIANGLES} triangles.`);
    chunks.push(out);
  });
  const all = new Float32Array(chunks.reduce((s, c) => s + c.length, 0));
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return all;
}

export async function analyzeGlbBuilding(buffer: ArrayBuffer): Promise<BuildingAnalysis> {
  if (buffer.byteLength > MAX_BUILDING_BYTES) throw new GlbImportError('tooBig', `The file is ${(buffer.byteLength / 1048576).toFixed(0)} MB; the limit is ${MAX_BUILDING_BYTES / 1048576} MB.`);
  const scene = await parseGlb(buffer);
  return analyzeBuilding(collectTriangles(scene));
}
