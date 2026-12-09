/**
 * The real shape of a fixture's light, for the viewer's spot lights.
 *
 * A three.js spot light is a cone that fades with a smoothstep and stops dead at its edge. A real fixture (and its IES file) keeps giving
 * some light far outside its beam, and that spill is what lights a wall up to the ceiling: on a wall the light arrives almost head-on at
 * wide angles, so a few percent of the peak still shows. Cut at the field angle, the scallop on a wall starts far below the fixture.
 *
 * So the nearest spots get a "cookie": a texture projected through the cone (SpotLight.map) that holds the intensity by angle, I(a) / Imax.
 * The cone is opened to where the profile falls below 0.5 % of its peak (at most 80 degrees), and the light's intensity is the peak in cd.
 *  - with an IES file: the file's profile (averaged round the axis, as the kernel does everywhere);
 *  - without: a smooth profile that is 50 % at half the beam angle (exp(-ln2 (a / half)^2.5)), with lumens kept: peak = lumens / integral(f(a) 2 pi sin a da).
 * The last TAPER degrees of the cone fade to 0, so a cut at 80 degrees does not draw a hard line along the top of a wall.
 */
import * as THREE from 'three';
import { DataUtils } from 'three';
import { axisProfile, typeOptics, type FixtureType, type Plan } from '@holoforge/plan-kernel';

const SIZE = 512;          // texels per side; the beam usually fills most of it, since the cone stops where the light does
const MAX_OUTER = 80;      // degrees: a projection cannot reach 90, and past 80 the texture's centre gets too few texels
const CUTOFF = 0.005;      // the cone ends where the light falls below this share of the peak
const STEP = 0.05;         // degrees per entry of the lookup table
const TAPER = 10;          // degrees before the cone's edge over which the shape fades out

export interface Cookie { map: THREE.DataTexture; outer: number; peakCd: number }

const cache = new Map<string, Cookie>();

/** Intensity by angle as a table (one entry per STEP degrees, 0..90), 0..1 of the peak. */
function profileTable(plan: Plan, type: FixtureType): Float32Array | null {
  const n = Math.round(90 / STEP) + 1, out = new Float32Array(n);
  const ies = type.ies ? plan.ies?.[type.ies] : undefined;
  if (ies) {
    const prof = axisProfile(ies).filter(([a]) => a <= 90);
    const peak = Math.max(0, ...prof.map((p) => p[1]));
    if (prof.length < 2 || peak <= 0) return null;
    let j = 0;
    for (let i = 0; i < n; i++) {
      const a = i * STEP;
      if (a > prof[prof.length - 1][0]) break; // 0 beyond the table
      while (j + 1 < prof.length && prof[j + 1][0] < a) j++;
      const [a0, c0] = prof[j], [a1, c1] = prof[Math.min(j + 1, prof.length - 1)];
      out[i] = Math.max(0, (a1 === a0 || a < a0 ? c0 : c0 + ((c1 - c0) * (a - a0)) / (a1 - a0)) / peak);
    }
    return out;
  }
  const half = Math.max(1, Math.min(type.beam, 179) / 2);
  for (let i = 0; i < n; i++) out[i] = Math.exp(-Math.LN2 * Math.pow((i * STEP) / half, 2.5));
  return out;
}

/** Angle (degrees) past which the light stays below CUTOFF of the peak; at least 3. */
export function outerAngle(table: Float32Array): number {
  let last = 0;
  for (let i = 0; i < table.length; i++) if (table[i] >= CUTOFF) last = i;
  return Math.min(MAX_OUTER, Math.max(3, last * STEP + 1));
}

/** Luminous flux (lm) of a profile with a peak of 1 cd: the integral of f(a) 2 pi sin(a) over the lower half. */
export function unitFlux(table: Float32Array): number {
  let s = 0;
  const d = (STEP * Math.PI) / 180;
  for (let i = 0; i < table.length; i++) s += table[i] * 2 * Math.PI * Math.sin(i * d) * d;
  return s;
}

/** The cookie of a type, or null for an omni type or an IES file with no usable data. Built once per type and kept. */
export function cookieFor(plan: Plan, type: FixtureType): Cookie | null {
  if (type.omni) return null;
  const key = type.ies ? `ies:${type.ies}:${type.lumens}` : `beam:${type.beam}:${type.lumens}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const table = profileTable(plan, type);
  if (!table) return null;
  const outer = outerAngle(table), t = Math.tan((outer * Math.PI) / 180);
  const data = new Uint16Array(SIZE * SIZE * 4), one = DataUtils.toHalfFloat(1);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const dx = ((x + 0.5) / SIZE) * 2 - 1, dy = ((y + 0.5) / SIZE) * 2 - 1;
    const a = (Math.atan(Math.hypot(dx, dy) * t) * 180) / Math.PI; // a point at angle a from the axis lands at radius tan(a) / tan(outer)
    const fade = Math.min(1, Math.max(0, (outer - a) / TAPER)), edge = fade * fade * (3 - 2 * fade);
    const v = a > outer ? 0 : edge * table[Math.min(table.length - 1, Math.round(a / STEP))], h = DataUtils.toHalfFloat(v), i = (y * SIZE + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = h; data[i + 3] = one;
  }
  const map = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  map.colorSpace = THREE.NoColorSpace; // linear factors, not a colour
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.needsUpdate = true;
  const peakCd = type.ies ? typeOptics(plan, type).cd : type.lumens / Math.max(unitFlux(table), 1e-6);
  const cookie = { map, outer, peakCd };
  cache.set(key, cookie);
  return cookie;
}
