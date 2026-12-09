/**
 * Imported GLB models in the 3D scene. A model is parsed once and cached; each prop is a clone placed with its
 * position, rotation and scale. A reference shell is drawn see-through. Loading is asynchronous: until a model has
 * been parsed its props are simply missing, and `onReady` is called so the caller can rebuild.
 */
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Level, ModelAsset, Plan } from '@holoforge/plan-kernel';
import { fromDataUrl, normalize, parseGlb } from '../../import/glb';

type Entry = { state: 'loading' } | { state: 'ready'; root: THREE.Group } | { state: 'failed' };
const cache = new Map<string, Entry>();
const keyOf = (m: ModelAsset): string => `${m.id}|${m.data.length}|${m.data.slice(-64)}`;

function load(model: ModelAsset): Promise<void> {
  const key = keyOf(model);
  if (cache.has(key)) return Promise.resolve();
  cache.set(key, { state: 'loading' });
  return parseGlb(fromDataUrl(model.data))
    .then((scene) => { cache.set(key, { state: 'ready', root: normalize(scene).root }); })
    .catch((e: unknown) => { console.warn(`Model ${model.name} could not be shown`, e); cache.set(key, { state: 'failed' }); });
}

/** Resolves when every model of the plan has been parsed (GLB export waits for this). */
export async function preloadModels(plan: Plan): Promise<void> {
  await Promise.all(Object.values(plan.models ?? {}).map(load));
}

/** The parsed model, or null while it loads (`onReady` fires then) or when it cannot be read. */
export function modelRoot(model: ModelAsset, onReady?: () => void): THREE.Group | null {
  const entry = cache.get(keyOf(model));
  if (!entry) void load(model).then(onReady);
  return entry?.state === 'ready' ? entry.root : null;
}

function ghost(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
      const c = m.clone(); c.transparent = true; c.opacity = Math.min(c.opacity, 0.35); c.depthWrite = false; return c;
    });
    mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
  });
}

/** Adds one object per prop of `level` to `group`. Reference shells are left out when `includeReference` is false (export). */
export function addProps(group: THREE.Group, plan: Plan, level: Level, includeReference: boolean, onReady: () => void): void {
  for (const prop of level.props) {
    if (prop.reference && !includeReference) continue;
    const model = plan.models?.[prop.asset];
    if (!model) continue;
    const entry = cache.get(keyOf(model));
    if (!entry) { void load(model).then(onReady); continue; }
    if (entry.state !== 'ready') continue;
    const wrapper = new THREE.Group();
    wrapper.name = `prop-${prop.id}`;
    wrapper.userData.propId = prop.id;
    wrapper.add(clone(entry.root));
    if (prop.reference) ghost(wrapper);
    wrapper.position.set(prop.position[0], prop.position[1], prop.position[2]);
    wrapper.rotation.y = prop.rotationY;
    wrapper.scale.setScalar(prop.scale);
    group.add(wrapper);
  }
}
