/** Sky, light levels and fixtures of an imported Aura lighting-lab scene. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { LightingScene } from '@holoforge/plan-kernel';

/** The lab's three skies (its SK table): gradient colours, hemisphere and sun light, fog and exposure. */
export interface SkyPreset { top: number; mid: number; hor: number; sun: number; sunLevel: number; sunAz: number; sunEl: number; hemiSky: number; hemiGround: number; hemiLevel: number; fog: [number, number, number]; exposure: number }
export const SKIES: Record<string, SkyPreset> = {
  day: { top: 0x2d6bc0, mid: 0x5f9ae0, hor: 0xcfe4f6, sun: 0xfff1d6, sunLevel: 2.4, sunAz: 60, sunEl: 40, hemiSky: 0x9ec4ee, hemiGround: 0x6b645a, hemiLevel: 0.9, fog: [0xcfe4f6, 90, 380], exposure: 0.8 },
  dusk: { top: 0x1b2d5e, mid: 0x6a5f9a, hor: 0xff9a5c, sun: 0xff9a60, sunLevel: 0.7, sunAz: 135, sunEl: 3, hemiSky: 0x6d8fc4, hemiGround: 0x15121a, hemiLevel: 0.55, fog: [0x8a7aa0, 110, 360], exposure: 1.05 },
  night: { top: 0x02040a, mid: 0x070c18, hor: 0x1c2433, sun: 0xbfd0ff, sunLevel: 0.28, sunAz: 150, sunEl: 35, hemiSky: 0x1d2b4a, hemiGround: 0x07070a, hemiLevel: 0.16, fog: [0x0a0f1a, 60, 300], exposure: 1.25 },
};
export const skyOf = (name: string): SkyPreset => SKIES[name] ?? SKIES.dusk;

/** The lab's lights were written for an older three.js whose light values are PI times smaller than today's. */
export const LEGACY = Math.PI;

/** A vertical gradient used as the background (top of the sky down to the horizon). */
export function skyBackground(p: SkyPreset): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d')!, grad = g.createLinearGradient(0, 0, 0, 256);
  const css = (n: number) => '#' + n.toString(16).padStart(6, '0');
  grad.addColorStop(0, css(p.top)); grad.addColorStop(0.55, css(p.mid)); grad.addColorStop(1, css(p.hor));
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Soft reflections for glass and metal (the lab used a cube camera for this). */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  return tex;
}

/** The lab's fixtures as spot lights, with a small dot at each. Intensity is an approximate conversion from the lab's scale. */
const INTENSITY_SCALE = 40;
const MAX_LIGHTS = 64;
export function buildLightingGroup(sc: LightingScene): THREE.Group {
  const group = new THREE.Group();
  group.name = 'lighting';
  const marker = new THREE.SphereGeometry(0.12, 12, 8);
  for (const f of sc.fixtures.slice(0, MAX_LIGHTS)) {
    const dot = new THREE.Mesh(marker, new THREE.MeshBasicMaterial({ color: f.on ? f.color : '#555555' }));
    dot.position.set(...f.at);
    group.add(dot);
    if (!f.on) continue;
    const spot = new THREE.SpotLight(f.color, f.intensity * INTENSITY_SCALE, 0, (f.angle * Math.PI) / 180, f.penumbra, 2);
    spot.position.set(...f.at);
    spot.target.position.set(...f.target);
    group.add(spot, spot.target);
  }
  return group;
}
