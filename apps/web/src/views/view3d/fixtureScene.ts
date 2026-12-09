/** Fixture bodies and a limited number of real lights for one level. */
import * as THREE from 'three';
import { modelQuat } from '../../export/orient';
import { modelRoot } from './propsScene';
import { FIXTURE_BODY_COLOR, PREVIEW_LIGHT_SCALE } from '../../export/lights';
import { F, fixtureY, levelElevation, lightSources, parseFixtureId, typeOptics, type Level, type Plan } from '@holoforge/plan-kernel';
import { cookieFor } from './iesCookie';

/** The viewer has no camera exposure: raw candela clips to white, so scale it (100 lux adds about 1 unit, near the sun's 1.4). Same factor as the preview GLB. */
const EXPOSURE = PREVIEW_LIGHT_SCALE;
/** Texture units are few (16 on most GPUs, shared with the materials' own maps): 6 shadow maps + 4 light shapes leaves room for the models. */
const MAX_SHADOWS = 6, MAX_SHAPED = 4;

/** Half the extent of a model's box along the light's axis once its own correction (Model fix X/Y/Z) is applied: the box is turned first. */
function alongAxis(size: readonly number[], rot: readonly number[] | undefined): number {
  const [x, y, z] = rot ?? [0, 0, 0], rad = Math.PI / 180;
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x * rad, y * rad, z * rad)).elements; // column-major: row 1 is e[1], e[5], e[9]
  return (Math.abs(m[1]) * size[0] + Math.abs(m[5]) * size[1] + Math.abs(m[9]) * size[2]) / 2;
}

export function buildFixtures(plan: Plan, level: Level, selection: readonly string[], cam: THREE.Vector3, onReady: () => void, ghostPicked = false): THREE.Group {
  const g = new THREE.Group(), li = plan.levels.indexOf(level), base = levelElevation(plan, level.id);
  const tab = plan.fixtures;
  if (!tab) return g;
  const picked = new Set(selection.map(parseFixtureId));
  const rows = tab.rows.filter((r) => r[F.lvl] === li);
  // One InstancedMesh per fixture type (one draw call however many fixtures); the selected ones are drawn apart, in red.
  const bodyMat = new THREE.MeshStandardMaterial({ color: FIXTURE_BODY_COLOR, roughness: 0.45, metalness: 0.2 });
  const pickedMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  const byType = new Map<number, number[][]>(), dummy = new THREE.Object3D();
  for (const r of rows) {
    const at = (r: number[]) => dummy.position.set(r[F.x], fixtureY(plan, r) - base, r[F.z]);
    const modelled = !!plan.models?.[tab.types[r[F.t]].model ?? ''];
    if (picked.has(r[F.id]) && modelled) { if (!ghostPicked) (byType.get(r[F.t]) ?? byType.set(r[F.t], []).get(r[F.t])!).push(r); } // a selected fixture with a model keeps its model (the 3D view draws a live copy while the model is being fixed)
    else if (picked.has(r[F.id])) {
      const [w, ht, d] = tab.types[r[F.t]].size;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, ht, d), pickedMat);
      m.position.copy(at(r));
      g.add(m);
    } else (byType.get(r[F.t]) ?? byType.set(r[F.t], []).get(r[F.t])!).push(r);
  }
  for (const [t, list] of byType) {
    const asset = plan.models?.[tab.types[t].model ?? ''];
    const root = asset && modelRoot(asset, onReady);
    if (asset && root) { // the uploaded body: still one draw call per part, however many fixtures
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        const part = o as THREE.Mesh;
        if (!part.isMesh) return;
        const inst = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((r, i) => {
          dummy.position.set(r[F.x], fixtureY(plan, r) - base, r[F.z]);
          dummy.quaternion.copy(modelQuat(tab.types[t], r));
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, -asset.size[1] / 2, 0)).multiply(part.matrixWorld));
        });
        g.add(inst);
      });
      dummy.quaternion.identity();
      continue;
    }
    const [w, ht, d] = tab.types[t].size;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(w, ht, d), bodyMat, list.length);
    mesh.name = `fixtures_${tab.types[t].id}`;
    list.forEach((r, i) => { dummy.position.set(r[F.x], fixtureY(plan, r) - base, r[F.z]); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
    mesh.instanceMatrix.needsUpdate = true;
    g.add(mesh);
  }
  // Bodies never cast: a lamp would shadow its own light.
  g.traverse((o) => { o.userData.noShadow = true; });
  let shadows = 0, maps = 0; // each shadow map and each light shape takes a texture unit, so only some spots get them
  for (const s of lightSources({ ...plan, fixtures: { ...tab, rows } }, cam, 24)) {
    const type = s.t >= 0 ? tab.types[s.t] : undefined;
    const cookie = type && !s.omni && maps < MAX_SHAPED ? cookieFor(plan, type) : null;
    // the light leaves from the front face of the body (the lens), not from inside it: half the body (or model) along the aim
    const asset = type && plan.models?.[type.model ?? ''];
    const half = s.omni || !type ? 0 : asset ? alongAxis(asset.size, type.modelRot) : type.size[1] / 2;
    const at = new THREE.Vector3(s.x, s.y - base, s.z).addScaledVector(new THREE.Vector3(...s.dir), half + 0.01);
    let light: THREE.PointLight | THREE.SpotLight;
    if (s.omni) light = new THREE.PointLight(s.rgb, s.cd * EXPOSURE);
    else if (cookie && type) {
      // the real shape: the cone opens to where the light ends and the texture gives the intensity by angle (s.cd carries the dimming)
      const rated = typeOptics(plan, type).cd, dim = rated > 0 ? s.cd / rated : 1;
      light = new THREE.SpotLight(s.rgb, cookie.peakCd * dim * EXPOSURE, 0, (cookie.outer * Math.PI) / 180, 0.02);
      light.map = cookie.map;
      light.shadow.camera.near = 0.02; // the texture only covers what is past the shadow camera's near plane
      maps++;
    } else light = new THREE.SpotLight(s.rgb, s.cd * EXPOSURE, 0, (s.halfAngle * Math.PI) / 180, s.penumbra);
    light.position.copy(at);
    if (light instanceof THREE.SpotLight) {
      light.target.position.set(at.x + s.dir[0], at.y + s.dir[1], at.z + s.dir[2]); g.add(light.target);
      if (shadows++ < MAX_SHADOWS) { light.castShadow = true; light.shadow.mapSize.set(512, 512); light.shadow.bias = -0.0005; light.shadow.normalBias = 0.02; }
    }
    g.add(light);
  }
  return g;
}
