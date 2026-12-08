/**
 * Builds the three.js objects for one level from the kernel's mesh data. Used by the 3D view and by GLB export,
 * so what you see is what you export.
 */
import * as THREE from 'three';
import { buildLevelMeshes, type Level, type MeshData, type Plan } from '@holoforge/plan-kernel';
import { makeMaterial } from '../../render/textures';
import { addProps } from './propsScene';

type Part = 'floor' | 'wall' | 'ceiling' | 'slab' | 'door' | 'frame' | 'glass';
export type Palette = Record<Part, THREE.ColorRepresentation>;

export function geometryOf(m: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.positions), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.normals), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(m.uvs), 2));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(m.indices), 1));
  g.computeBoundingSphere();
  return g;
}

/** The 3D colours from the theme variables in styles.css. */
export function paletteFromCss(): Palette {
  const c = (n: string) => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(n).trim());
  return { floor: c('--view3d-floor'), wall: c('--view3d-wall'), ceiling: c('--view3d-ceiling'), slab: c('--view3d-slab'), door: c('--view3d-door'), frame: c('--view3d-frame'), glass: c('--view3d-glass') };
}

/**
 * One group per level. Meshes are named like the kernel's: floor / wall / ceiling / slab / door / frame / glass, and
 * `floor@m1` etc. for surfaces with a finish (those use the plan's material, with its texture). Names carry over into the GLB.
 * `onImageReady` is called when a picture texture or an imported model has finished loading, so the caller can redraw.
 * Imported GLB models are added as `prop-<id>` groups; a reference shell is left out when `includeReference` is false.
 */
export function buildLevelGroup(plan: Plan, level: Level, palette: Palette, skip: readonly Part[] = [], onImageReady: () => void = () => undefined, includeReference = true): THREE.Group {
  const meshes = buildLevelMeshes(plan, level);
  const group = new THREE.Group();
  group.name = `level-${level.id}`;
  for (const [key, data] of Object.entries(meshes)) {
    const [part, materialId] = key.split('@') as [Part, string | undefined];
    if (data.indices.length === 0 || skip.includes(part)) continue;
    const finish = materialId ? plan.materials?.[materialId] : undefined;
    const glass = part === 'glass';
    const material = finish
      ? makeMaterial(finish, onImageReady)
      : new THREE.MeshStandardMaterial({ color: palette[part], roughness: glass ? 0.1 : 0.9, metalness: 0, transparent: glass, opacity: glass ? 0.35 : 1, depthWrite: !glass, name: part });
    const mesh = new THREE.Mesh(geometryOf(data), material);
    mesh.name = key;
    group.add(mesh);
  }
  addProps(group, plan, level, includeReference, onImageReady); // imported GLB models (3D view, walking and export all get them)
  return group;
}

export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    mesh.geometry?.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((m) => { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); });
  });
}
