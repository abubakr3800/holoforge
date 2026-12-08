import { beforeAll, expect, test } from 'vitest';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { addFixture, addGroup, createEmptyPlan, ensureFixtures, updateGroup, F, type Plan } from '@holoforge/plan-kernel';
import { buildExportLights, kelvinRgb, PREVIEW_LIGHT_SCALE } from './lights';

// three's exporter reads its buffers with FileReader, which Node does not have.
beforeAll(() => {
  (globalThis as any).FileReader = class { result: any; onloadend: (() => void) | null = null; onerror: any;
    readAsArrayBuffer(b: Blob) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
    readAsDataURL(b: Blob) { b.arrayBuffer().then((r) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); this.onloadend?.(); }); } };
});

async function glbJson(plan: Plan, scale?: number): Promise<any> {
  const lights = buildExportLights(plan, { scale })!;
  const scene = new THREE.Scene();
  scene.add(lights.group);
  const buf = (await new GLTFExporter().parseAsync(scene, { binary: true, trs: true })) as ArrayBuffer;
  const dv = new DataView(buf), len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)));
}
const quatToAim = (q: number[] = [0, 0, 0, 1]) => new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3])); // no rotation key = identity
const lightNode = (j: any, i: number) => j.nodes.find((n: any) => n.name === i + '' || n.extensions?.KHR_lights_punctual?.light === i);

test('no fixtures: nothing to export', () => {
  expect(buildExportLights(createEmptyPlan())).toBeNull();
});

test('fixtures become KHR_lights_punctual lights with the right type, cone, candela and direction', async () => {
  const plan = createEmptyPlan();
  ensureFixtures(plan);
  addFixture(plan, { type: 0, level: 0, x: 2, z: 3 });            // downlight, ceiling, aims straight down
  addFixture(plan, { type: 3, level: 0, x: 5, z: 1 });            // pendant globe: omni
  addFixture(plan, { type: 1, level: 0, x: 1, z: 1, pan: 90, tilt: 90 }); // spot aimed horizontally toward +z
  const j = await glbJson(plan);
  expect(j.extensionsUsed).toContain('KHR_lights_punctual');
  const lights = j.extensions.KHR_lights_punctual.lights;
  expect(lights.map((l: any) => l.type)).toEqual(['spot', 'point', 'spot']);
  expect(lights[0].spot.outerConeAngle).toBeGreaterThan(0.5);
  expect(lights[0].spot.outerConeAngle).toBeLessThanOrEqual(Math.PI / 2);
  expect(lights[0].spot.innerConeAngle).toBeLessThan(lights[0].spot.outerConeAngle);
  expect(lights.every((l: any) => l.intensity > 0)).toBe(true);
  // the nodes: fixture_<id> carries the pose and the metadata, its child carries the light
  const fx = j.nodes.filter((n: any) => /^fixture_/.test(n.name));
  expect(fx).toHaveLength(3);
  expect(fx[0].extras.holoforge).toMatchObject({ kind: 'fixture', type: 'downlight', mount: 'ceiling', on: true, level: 'L0' });
  const down = quatToAim(fx[0].rotation), side = quatToAim(fx[2].rotation);
  expect(down.y).toBeCloseTo(-1, 5);
  expect(side.z).toBeCloseTo(1, 5); expect(Math.abs(side.y)).toBeLessThan(1e-6);
  expect(fx[0].translation[1]).toBeCloseTo(plan.levels[0].height - plan.levels[0].slab, 5); // on the ceiling
  expect(j.nodes.find((n: any) => n.name === 'Lighting').extras.holoforge.fixtures).toBe(3);
  for (let i = 0; i < 3; i++) expect(lightNode(j, i).translation ?? [0, 0, 0]).toEqual([0, 0, 0]); // the light sits exactly on its fixture
});

test('a fixture whose group is off is exported with intensity 0 and keeps its rated candela', async () => {
  const plan = createEmptyPlan();
  ensureFixtures(plan);
  const g = addGroup(plan, 'Corridor').id!;
  addFixture(plan, { type: 0, level: 0, x: 0, z: 0, group: g });
  const lit = (await glbJson(plan)).extensions.KHR_lights_punctual.lights[0].intensity;
  updateGroup(plan, g, { on: false });
  const j = await glbJson(plan);
  expect(j.extensions.KHR_lights_punctual.lights[0].intensity).toBe(0);
  const meta = j.nodes.find((n: any) => n.name === 'fixture_1').extras.holoforge;
  expect(meta).toMatchObject({ on: false, group: g, groupName: 'Corridor' });
  expect(meta.ratedCandela).toBeCloseTo(lit, 1);
});

test('shared body meshes: 100 fixtures of one type write one mesh', async () => {
  const plan = createEmptyPlan();
  ensureFixtures(plan);
  for (let i = 0; i < 100; i++) addFixture(plan, { type: 0, level: 0, x: i, z: 0 });
  const j = await glbJson(plan);
  expect(j.meshes).toHaveLength(1);
  expect(j.extensions.KHR_lights_punctual.lights).toHaveLength(100);
});

test('Aura lab fixtures are exported as spot lights aimed at their target', async () => {
  const plan = createEmptyPlan();
  (plan as any).lighting = { fixtures: [{ kind: 'flood', at: [0, 5, 10], target: [0, 5, 0], intensity: 2, angle: 30, penumbra: 0.5, color: '#ffc98a', on: true }, { kind: 'spike', at: [1, 0, 1], target: [1, 4, 1], intensity: 1, angle: 20, penumbra: 0.3, color: '#ffffff', on: false }] };
  const j = await glbJson(plan);
  const lights = j.extensions.KHR_lights_punctual.lights;
  expect(lights).toHaveLength(2);
  expect(lights[0].intensity).toBeCloseTo(80); expect(lights[1].intensity).toBe(0);
  const n = j.nodes.filter((x: any) => /^labfixture_/.test(x.name));
  expect(quatToAim(n[0].rotation).z).toBeCloseTo(-1, 5);   // looks from z=10 toward z=0
  expect(quatToAim(n[1].rotation).y).toBeCloseTo(1, 5);    // up light
  expect(n[0].extras.holoforge).toMatchObject({ source: 'aura-lab', type: 'flood', on: true });
});

test('colour temperature: warm is redder than cool', () => {
  const w = kelvinRgb(2700), c = kelvinRgb(6500);
  expect(w[0]).toBe(1); expect(w[2]).toBeLessThan(c[2]);
});

test('the light scale multiplies the written intensity but not ratedCandela', async () => {
  const plan = createEmptyPlan();
  ensureFixtures(plan);
  addFixture(plan, { type: 0, level: 0, x: 0, z: 0 });
  const phys = await glbJson(plan), prev = await glbJson(plan, PREVIEW_LIGHT_SCALE);
  const a = phys.extensions.KHR_lights_punctual.lights[0].intensity, b = prev.extensions.KHR_lights_punctual.lights[0].intensity;
  expect(b).toBeCloseTo(a * PREVIEW_LIGHT_SCALE, 6);
  const rated = (j: any) => j.nodes.find((n: any) => n.name === 'fixture_1').extras.holoforge.ratedCandela;
  expect(rated(prev)).toBeCloseTo(rated(phys), 6);
  expect(prev.nodes.find((n: any) => n.name === 'fixture_1').extras.holoforge.exportScale).toBe(PREVIEW_LIGHT_SCALE);
});
