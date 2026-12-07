/**
 * Draws an imported Statue Lab environment: its floor / wall / ceiling planes and its global light settings.
 * Hidden planes (vis: false in the file) are not drawn, which is how the lab keeps its open sides.
 */
import * as THREE from 'three';
import type { LabEnvironment } from '@holoforge/plan-kernel';

/** Colour of a light of the given temperature in kelvin (Tanner Helland's approximation, good from 1000 K to 40000 K). */
export function kelvinToColor(kelvin: number): THREE.Color {
  const t = Math.min(Math.max(kelvin, 1000), 40000) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (v: number) => Math.min(255, Math.max(0, v)) / 255;
  return new THREE.Color().setRGB(c(r), c(g), c(b), THREE.SRGBColorSpace);
}

const n = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : d);

/** Exposure in stops (G.ev) as a tone-mapping multiplier. */
export const exposureOf = (lab: LabEnvironment | undefined): number => (lab ? Math.pow(2, n(lab.globals.ev, 0)) : 1);

/** Scale from the file's ambient value (G.amb, 3 by default in the lab) to this viewer's light intensity. An approximation. */
const AMBIENT_SCALE = 0.3;

/** `withLights` is false for GLB export: lights are not part of the model file. */
export function buildLabGroup(lab: LabEnvironment, withLights = true): THREE.Group {
  const group = new THREE.Group();
  group.name = 'lab';
  lab.planes.forEach((pl, i) => {
    if (!pl.visible) return;
    const mat = new THREE.MeshStandardMaterial({ color: pl.color, roughness: pl.roughness, metalness: pl.metalness, side: THREE.DoubleSide, name: pl.surface });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pl.size[0], pl.size[1]), mat);
    mesh.name = `lab-${pl.surface}-${i}`;
    mesh.position.set(...pl.p);
    mesh.rotation.set(pl.q[0], pl.q[1], pl.q[2], 'XYZ');
    mesh.scale.set(...pl.s);
    group.add(mesh);
  });
  const amb = n(lab.globals.amb, 0);
  if (withLights && amb > 0) {
    const color = lab.globals.envOn === false ? new THREE.Color(0xffffff) : kelvinToColor(n(lab.globals.envK, 6500));
    group.add(new THREE.AmbientLight(color, amb * AMBIENT_SCALE));
  }
  return group;
}
