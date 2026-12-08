/** GLB export: the same level meshes the 3D view shows, in metres, Y up, written as one binary glTF file. */
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { Plan } from '@holoforge/plan-kernel';
import { buildLevelGroup, disposeObject } from '../views/view3d/sceneBuilder';
import { loadImage } from '../render/textures';
import { preloadModels } from '../views/view3d/propsScene';
import { buildExportLights, PREVIEW_LIGHT_SCALE } from './lights';

const EXPORT_PALETTE = { floor: '#8a8a8a', wall: '#f2f2f2', ceiling: '#e0e0e0', slab: '#777777', door: '#9c6b3f', frame: '#e8e8e8', glass: '#a9d3e8' };

export type LightMode = 'preview' | 'physical';

/**
 * `lights: false` leaves the fixtures out (the default is to export them as glTF lights).
 * `lightMode`: 'preview' (default) scales plan fixtures by PREVIEW_LIGHT_SCALE so a viewer without exposure looks like this tool;
 * 'physical' writes the real candela (for Unity HDRP / Blender, which expose the camera).
 */
export async function exportGlb(plan: Plan, name: string, opts: { lights?: boolean; lightMode?: LightMode } = {}): Promise<Blob> {
  const lightMode: LightMode = opts.lightMode ?? 'preview';
  await Promise.all(Object.values(plan.materials ?? {}).filter((m) => m.image).map((m) => loadImage(m.image!))); // pictures must be loaded before they can be written
  await preloadModels(plan); // imported models must be parsed before they can be written
  const scene = new THREE.Scene();
  scene.name = name;
  let elevation = 0;
  for (const level of plan.levels) {
    const group = buildLevelGroup(plan, level, EXPORT_PALETTE, [], undefined, false); // reference shells are not exported
    group.position.y = elevation; // stacked levels (stairs and level elevations arrive in a later step)
    scene.add(group);
    elevation += level.height;
  }
  const lights = opts.lights === false ? null : buildExportLights(plan, { scale: lightMode === 'preview' ? PREVIEW_LIGHT_SCALE : 1 });
  if (lights) scene.add(lights.group);
  scene.userData = { holoforge: { generator: 'Holoforge', units: 'm', up: 'Y', levels: plan.levels.length, fixtures: lights?.count ?? 0, lightMode, lightScale: lightMode === 'preview' ? PREVIEW_LIGHT_SCALE : 1 } };
  try {
    const buffer = (await new GLTFExporter().parseAsync(scene, { binary: true, trs: true })) as ArrayBuffer;
    return new Blob([buffer], { type: 'model/gltf-binary' });
  } finally { disposeObject(scene); }
}
