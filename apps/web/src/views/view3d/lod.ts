/** Viewer only (export keeps full detail): far models are drawn with fewer triangles. */
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

const cache = new Map<string, Uint32Array>();

function lighter(g: THREE.BufferGeometry, ratio: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position'), index = g.index;
  if (!index || index.count < 3000 || g.groups.length > 1 || !(pos instanceof THREE.BufferAttribute) || !(pos.array instanceof Float32Array)) return g;
  const key = `${g.uuid}|${ratio}`;
  let ids: Uint32Array | undefined = cache.get(key);
  if (!ids) {
    ids = MeshoptSimplifier.simplify(new Uint32Array(index.array), pos.array, 3, Math.floor((index.count * ratio) / 3) * 3, ratio < 0.2 ? 0.2 : 0.05)[0];
    cache.set(key, ids);
  }
  const out = new THREE.BufferGeometry(); // shares the vertex data; only the index is new
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  out.setIndex(new THREE.BufferAttribute(ids!, 1));
  return out;
}

export function applyLod(root: THREE.Object3D, onReady: () => void): void {
  const props: THREE.Object3D[] = [];
  root.traverse((o) => { if (o.userData.propId) props.push(o); });
  if (!props.length || !MeshoptSimplifier.supported) return;
  if (!ready) { void MeshoptSimplifier.ready.then(() => { ready = true; onReady(); }); return; }
  for (const wrapper of props) {
    const full = wrapper.children[0];
    if (!full || (full as THREE.SkinnedMesh).isSkinnedMesh) continue;
    const size = new THREE.Box3().setFromObject(wrapper).getSize(new THREE.Vector3()).length();
    const lod = new THREE.LOD();
    wrapper.remove(full);
    lod.addLevel(full, 0);
    for (const [ratio, distance] of [[0.3, size * 4 + 4], [0.08, size * 10 + 10]]) {
      const copy = full.clone(true);
      copy.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) m.geometry = lighter(m.geometry, ratio); });
      lod.addLevel(copy, distance);
    }
    wrapper.add(lod);
  }
}
let ready = false;
