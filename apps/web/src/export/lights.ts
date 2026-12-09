/**
 * Lights for the GLB: every fixture of the design becomes a real glTF light (KHR_lights_punctual), so Unity (glTFast) and Blender make
 * Light components out of them instead of loose meshes. Each fixture is one node:
 *
 *   fixture_<id>            position + rotation of the fixture; extras.holoforge = what it is (type, lumens, watts, CCT, beam, mount, group...)
 *     light_<id>            the light itself (spot, or point for omni bulbs), pointing along -Z as glTF requires
 *     body                  a small black shape (the lamp body) behind the light; one shared mesh per type
 *
 * Intensity is in candela, the unit glTF uses for spot and point lights (times `opts.scale`: 1 = physical, PREVIEW_LIGHT_SCALE = what a viewer without exposure can show).
 * `extras.holoforge.ratedCandela` is always the physical value, whatever the scale. A fixture that is switched off (or its group, or dimmed to 0)
 * is still exported, with intensity 0 and `extras.holoforge.ratedCandela` holding what it gives when on.
 *
 * Two sources are read: the plan's fixture table (`plan.fixtures`, the 13-number rows of the kernel) and the Aura lab's list
 * (`plan.lighting.fixtures`: position, target, intensity, angle, penumbra, colour), when a project has one.
 */
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { modelQuat } from './orient';
import { modelRoot } from '../views/view3d/propsScene';
import { F, MOUNT, effective, fixtureAim, fixtureY, typeOptics, type FixtureType, type Plan } from '@holoforge/plan-kernel';

/** Default colour of every fixture body: black. The 3D viewer and the export use the same. */
export const FIXTURE_BODY_COLOR = 0x111111;

/** The in-app 3D viewer has no camera exposure, so it shows plan fixtures at candela x this factor (100 lux adds about 1 unit). The "preview" GLB uses it too. */
export const PREVIEW_LIGHT_SCALE = 0.01;

/** The Aura lab's intensity scale to candela (the same factor the 3D viewer uses for its lab lights). */
export const LAB_CANDELA_PER_UNIT = 40;
const MAX_HALF_ANGLE = (89 * Math.PI) / 180; // glTF: the outer cone is at most 90 degrees

/** Colour of a white light of this temperature (Tanner Helland's approximation, 1000 K to 40000 K), as sRGB 0..1. */
export function kelvinRgb(kelvin: number): [number, number, number] {
  const t = Math.min(Math.max(kelvin, 1000), 40000) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (v: number) => Math.min(255, Math.max(0, v)) / 255;
  return [c(r), c(g), c(b)];
}

const MOUNT_NAME = ['floor', 'wall', 'ceiling', 'pendant'] as const;
const FRONT = new THREE.Vector3(0, 0, -1);
const num = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : d);

function makeLight(rgb: [number, number, number], cd: number, omni: boolean, halfAngle: number, penumbra: number): THREE.Light {
  const color = new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
  if (omni) { const p = new THREE.PointLight(color, cd, 0, 2); p.position.set(0, 0, 0); return p; }
  const spot = new THREE.SpotLight(color, cd, 0, Math.min(Math.max(halfAngle, 0.01), MAX_HALF_ANGLE), Math.min(Math.max(penumbra, 0), 1), 2);
  spot.position.set(0, 0, 0); // three starts a spot light 1 m up; here it must sit exactly on the fixture
  (spot as { target: THREE.Object3D | null }).target = null; // the direction is the node's rotation; no helper node is written
  return spot;
}

export interface LightsResult { group: THREE.Group; count: number }

/** Builds the "Lighting" group, or null when the design has no fixtures. Positions are world metres (level heights included). */
export function buildExportLights(plan: Plan, opts: { scale?: number } = {}): LightsResult | null {
  const scale = opts.scale ?? 1; // multiplies the plan fixtures' intensity only; the Aura lab's fixtures are already at viewer scale
  const group = new THREE.Group();
  group.name = 'Lighting';
  const geometries = new Map<number, THREE.BufferGeometry>(), materials = new Map<string, THREE.MeshStandardMaterial>();
  let count = 0;

  const body = (type: FixtureType, index: number, row: readonly number[], node: THREE.Quaternion): THREE.Object3D => {
    const asset = plan.models?.[type.model ?? ''], root = asset && modelRoot(asset);
    if (asset && root) { // inside the fixture node -Z is the aim, so the model's "down" is turned onto it
      const outer = new THREE.Group(), inner = clone(root);
      outer.name = 'body';
      outer.quaternion.copy(node).invert().multiply(modelQuat(type, row));
      inner.position.y -= asset.size[1] / 2;
      outer.add(inner);
      return outer;
    }
    let geo = geometries.get(index);
    if (!geo) {
      const [sx, sy, sz] = type.size;
      geo = type.shape === 'box' ? new THREE.BoxGeometry(sx, sz, sy) : type.shape === 'sphere' ? new THREE.SphereGeometry(sx / 2, 16, 12) : new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 16).rotateX(Math.PI / 2);
      geo.name = `body_${type.id}`;
      geometries.set(index, geo);
    }
    let mat = materials.get('body');
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: FIXTURE_BODY_COLOR, roughness: 0.45, metalness: 0.2, name: 'fixture_body' }); // black, no glow: the light itself is the glTF light
      materials.set('body', mat);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'body';
    mesh.position.z = type.size[1] / 2; // behind the light, which shines out of the front face
    return mesh;
  };

  // 1. the fixture table
  const tab = plan.fixtures;
  if (tab) for (const row of tab.rows) {
    const type = tab.types[row[F.t]];
    if (!type) continue;
    const e = effective(tab, row), o = typeOptics(plan, type);
    const rated = o.cd * row[F.dim] * (row[F.grp] ? tab.groups.find((g) => g.id === row[F.grp])?.dim ?? 1 : 1);
    const k = kelvinRgb(type.cct), m = row[F.rgb];
    const rgb: [number, number, number] = [k[0] * (((m >> 16) & 255) / 255), k[1] * (((m >> 8) & 255) / 255), k[2] * ((m & 255) / 255)];
    const on = e.on && e.dim > 0;
    const node = new THREE.Group();
    node.name = `fixture_${row[F.id]}`;
    node.position.set(row[F.x], fixtureY(plan, row), row[F.z]);
    node.quaternion.setFromUnitVectors(FRONT, new THREE.Vector3(...fixtureAim(row)).normalize());
    const light = makeLight(rgb, on ? o.cd * e.dim * scale : 0, type.omni, o.halfAngle * (Math.PI / 180), o.penumbra);
    light.name = `light_${row[F.id]}`;
    node.add(light, body(type, row[F.t], row, node.quaternion));
    node.userData = { holoforge: {
      kind: 'fixture', source: 'plan', id: row[F.id], type: type.id, typeName: type.name.en, lumens: type.lumens, watts: type.watts, cct: type.cct, beamDeg: type.beam, omni: type.omni,
      mount: MOUNT_NAME[row[F.mount] as 0 | 1 | 2 | 3], level: plan.levels[row[F.lvl]]?.id ?? String(row[F.lvl]), dim: row[F.dim], on, group: row[F.grp] || null,
      groupName: row[F.grp] ? tab.groups.find((g) => g.id === row[F.grp])?.name ?? null : null, ratedCandela: Math.round(rated * 100) / 100, exportScale: scale, ies: type.ies ?? null,
    } };
    group.add(node);
    count++;
  }

  // 2. the Aura lab's fixtures, when the project has them
  const lab = (plan as unknown as { lighting?: { fixtures?: unknown } }).lighting?.fixtures;
  if (Array.isArray(lab)) lab.forEach((f: Record<string, unknown>, i) => {
    const at = Array.isArray(f.at) ? f.at.map((v) => num(v, 0)) : [0, 0, 0], tg = Array.isArray(f.target) ? f.target.map((v) => num(v, 0)) : [at[0], at[1] - 1, at[2]];
    const dir = new THREE.Vector3(tg[0] - at[0], tg[1] - at[1], tg[2] - at[2]);
    if (dir.lengthSq() < 1e-9) dir.set(0, -1, 0);
    const hex = typeof f.color === 'string' && /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : '#ffffff';
    const n = parseInt(hex.slice(1), 16), srgb = { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
    const on = f.on === true || f.on === 1, rated = Math.max(num(f.intensity, 1), 0) * LAB_CANDELA_PER_UNIT;
    const node = new THREE.Group();
    node.name = `labfixture_${i + 1}`;
    node.position.set(at[0], at[1], at[2]);
    node.quaternion.setFromUnitVectors(FRONT, dir.normalize());
    const light = makeLight([srgb.r, srgb.g, srgb.b], on ? rated : 0, false, (Math.min(Math.max(num(f.angle, 30), 1), 90) * Math.PI) / 180, num(f.penumbra, 0.5));
    light.name = `light_lab_${i + 1}`;
    node.add(light);
    node.userData = { holoforge: { kind: 'fixture', source: 'aura-lab', id: i + 1, type: typeof f.kind === 'string' ? f.kind : 'flood', on, ratedCandela: Math.round(rated * 100) / 100, color: hex } };
    group.add(node);
    count++;
  });

  if (!count) return null;
  group.userData = { holoforge: { kind: 'lighting', fixtures: count } };
  return { group, count };
}
