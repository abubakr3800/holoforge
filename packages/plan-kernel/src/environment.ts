/**
 * Environment: the sun, the sky and the time of day. Pure maths (no three.js): the web view turns the numbers into lights and colours.
 *
 * PURPOSE: given a place (latitude), a day of the year, a time of day and which way the plan faces, say where the sun is and how bright and
 * what colour the light and sky are. Everything is editable in the Environment panel.
 * METHOD: the sun's direction in East-North-Up from the standard declination / hour-angle formulas:
 *   decl = 23.44 deg * sin(360/365 * (284 + day)),  H = 15 deg * (hour - 12)
 *   E = -cos(decl) sin(H)    N = sin(decl) cos(lat) - cos(decl) sin(lat) cos(H)    U = sin(decl) sin(lat) + cos(decl) cos(lat) cos(H)
 * Accurate to about a degree, which is plenty for a design preview (it is not an almanac). `hour` is local SOLAR time: 12 = sun due south/north.
 * PLAN AXES: the plan's -z direction (up on screen) has compass bearing `north`; +x is then bearing north+90. Y is up.
 * INVARIANT: the returned direction is a unit vector pointing FROM the scene TOWARD the sun.
 * HOW TO TEST: test/environment.test.ts (equinox noon, solstices, midnight, rotation of the plan).
 */
import type { Plan } from './model';

export type Weather = 'clear' | 'cloudy' | 'overcast';

export interface Environment {
  /** Local solar time, 0..24 (12 = noon). */ hour: number;
  /** Day of the year, 1..365. */ day: number;
  /** Degrees north (negative south), -66..66. */ latitude: number;
  /** Compass bearing in degrees of the plan's up direction (-z). 0 = the top of the plan faces north. */ north: number;
  weather: Weather;
  /** Brightness of the picture, 0.2..3 (tone-mapping exposure). */ exposure: number;
  /** Sun shadows on or off. */ shadows: boolean;
  /** Scales the light of fixtures against the sun (1 = default look). */ fixtureGain: number;
}

/** Giza, 21 March, 10:00 (a bright morning), top of the plan facing north. */
export const DEFAULT_ENVIRONMENT: Environment = { hour: 10, day: 80, latitude: 30, north: 0, weather: 'clear', exposure: 1, shadows: true, fixtureGain: 1 };
export const environmentOf = (plan: Plan): Environment => ({ ...DEFAULT_ENVIRONMENT, ...plan.environment });

const RAD = Math.PI / 180;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The sun in compass terms and as a plan vector. `elevation` in degrees above the horizon; `azimuth` is the compass bearing (0 = north, 90 = east). */
export interface SunPosition { elevation: number; azimuth: number; dir: [number, number, number] }

export function sunPosition(env: Pick<Environment, 'hour' | 'day' | 'latitude' | 'north'>): SunPosition {
  const decl = 23.44 * RAD * Math.sin(((360 / 365) * (284 + env.day)) * RAD);
  const H = 15 * (env.hour - 12) * RAD, lat = env.latitude * RAD;
  const E = -Math.cos(decl) * Math.sin(H);
  const N = Math.sin(decl) * Math.cos(lat) - Math.cos(decl) * Math.sin(lat) * Math.cos(H);
  const U = Math.sin(decl) * Math.sin(lat) + Math.cos(decl) * Math.cos(lat) * Math.cos(H);
  const bearing = (Math.atan2(E, N) / RAD + 360) % 360;
  const rel = (bearing - env.north) * RAD, horiz = Math.hypot(E, N);
  return { elevation: Math.asin(clamp(U, -1, 1)) / RAD, azimuth: bearing, dir: [Math.sin(rel) * horiz, U, -Math.cos(rel) * horiz] };
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixRgb = (a: number, b: number, t: number): number => {
  const k = clamp(t, 0, 1);
  return (Math.round(mix((a >> 16) & 255, (b >> 16) & 255, k)) << 16) | (Math.round(mix((a >> 8) & 255, (b >> 8) & 255, k)) << 8) | Math.round(mix(a & 255, b & 255, k));
};
const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** What the renderer needs: all colours are 0xRRGGBB, all intensities are in the app's light units (about 3 = a bright sun). */
export interface SkyState {
  sun: SunPosition;
  /** 0 (night) .. 1 (full day). */ daylight: number;
  sunColor: number; sunIntensity: number;
  skyColor: number; groundColor: number; ambient: number;
  background: number;
  /** Direction of the faint moon light at night (same convention as the sun). */ moonIntensity: number;
}

export function skyState(env: Environment): SkyState {
  const sun = sunPosition(env);
  const el = sun.elevation;
  const daylight = smooth(-6, 12, el);                 // twilight begins at -6 deg and the day is full at 12 deg
  const direct = smooth(-1, 8, el) * (env.weather === 'clear' ? 1 : env.weather === 'cloudy' ? 0.45 : 0.05);
  // low sun is orange, high sun is nearly white
  const sunColor = mixRgb(0xff8a3d, 0xfff2de, smooth(0, 25, el));
  const twilight = smooth(-8, 0, el) * (1 - smooth(0, 14, el));
  const dayTop = env.weather === 'clear' ? 0x7fb8f2 : env.weather === 'cloudy' ? 0x9fb4c8 : 0x9aa4ad;
  let skyColor = mixRgb(0x070b16, dayTop, daylight);
  skyColor = mixRgb(skyColor, 0xe9946a, twilight * 0.55);
  const groundColor = mixRgb(0x0b0b0e, 0x7a6f62, daylight);
  const ambient = mix(0.12, env.weather === 'overcast' ? 1.5 : 1.0, daylight);
  return {
    sun, daylight, sunColor, sunIntensity: 3.4 * direct, skyColor, groundColor, ambient,
    background: mixRgb(skyColor, 0xffffff, env.weather === 'overcast' ? 0.15 : 0.05 * daylight),
    moonIntensity: 0.12 * (1 - daylight),
  };
}

/** `hour` as "HH:MM". */
export function formatHour(hour: number): string {
  const total = Math.round(((hour % 24) + 24) % 24 * 60) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Day of the year (1..365) from a month and day, for the date pickers. */
export function dayOfYear(month: number, day: number): number {
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days.slice(0, clamp(month, 1, 12) - 1).reduce((a, b) => a + b, 0) + clamp(day, 1, days[clamp(month, 1, 12) - 1]);
}
export function monthDay(day: number): { month: number; day: number } {
  const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let d = clamp(Math.round(day), 1, 365), m = 0;
  while (d > days[m]) { d -= days[m]; m++; }
  return { month: m + 1, day: d };
}

/** A new environment with `patch` applied and every value forced into its allowed range. */
export function updateEnvironment(plan: Plan, patch: Partial<Environment>): void {
  const next = { ...environmentOf(plan), ...patch };
  plan.environment = {
    hour: clamp(next.hour, 0, 24), day: clamp(Math.round(next.day), 1, 365), latitude: clamp(next.latitude, -66, 66),
    north: ((next.north % 360) + 360) % 360, weather: next.weather, exposure: clamp(next.exposure, 0.2, 3),
    shadows: !!next.shadows, fixtureGain: clamp(next.fixtureGain, 0, 20),
  };
}
