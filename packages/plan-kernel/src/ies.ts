/**
 * IES photometric files (IESNA LM-63): reading them and turning them into what the 3D view needs.
 *
 * PURPOSE: a manufacturer's .ies file lists the light's intensity (candela) at many angles. We read it once, keep a compact table in the plan
 * (so the project is self-contained), and derive: peak intensity, beam angle (50% of peak), field angle (10% of peak), total light (lumens).
 * FORMAT (what the parser expects): header lines (keywords in [BRACKETS]), then `TILT=NONE` (or `TILT=INCLUDE` followed by 3 more blocks),
 * then numbers: lamps, lumens-per-lamp, candela multiplier, #vertical angles, #horizontal angles, photometric type (1 = C, 2 = B, 3 = A),
 * units (1 feet, 2 metres), width, length, height, ballast factor, version factor, watts; then the vertical angles, the horizontal angles,
 * and for each horizontal angle one row of candela values (one per vertical angle).
 * WHAT WE KEEP: `cd[h][v]` rounded to 0.1 cd. For drawing we average over the horizontal angles: a profile of intensity by angle from the beam axis.
 * INVARIANT: angles are strictly increasing; every cd >= 0; maxCd > 0.
 * GOTCHA: some files wrap numbers over several lines, use commas, or lack the [TEST] keywords: we read all numbers after TILT as one stream.
 * HOW TO TEST: test/ies.test.ts (a symmetrical downlight, a wrapped file, a bad file, TILT=INCLUDE).
 */
import type { Id } from './model';

export interface IesProfile {
  id: Id; name: string;
  /** Vertical angles (degrees) and horizontal angles (degrees). */
  v: number[]; h: number[];
  /** cd[horizontalIndex][verticalIndex], already multiplied by the file's multiplier. */
  cd: number[][];
  /** Lumens the file declares per lamp times lamps (0 or negative in the file = absolute photometry, then calculated). */
  lumens: number;
  watts: number;
  maxCd: number;
  /** Full angles in degrees where the intensity falls to 50% (beam) and 10% (field) of the peak, seen from the axis. */
  beam: number; field: number;
  /** Photometric type of the file: 1 = C, 2 = B, 3 = A. */
  type: 1 | 2 | 3;
}

export type IesResult = { ok: true; profile: IesProfile } | { ok: false; message: string };

const num = (s: string): number => Number(s);

export function parseIes(text: string, id: Id, name = id): IesResult {
  const lines = text.replace(/\r/g, '').split('\n');
  const tilt = lines.findIndex((l) => /^\s*TILT\s*=/i.test(l));
  if (tilt < 0) return { ok: false, message: 'Not an IES file: there is no TILT line.' };
  let rest = lines.slice(tilt + 1).join(' ').split(/[\s,]+/).filter((x) => x !== '');
  let at = 0;
  if (/INCLUDE/i.test(lines[tilt])) {
    // TILT=INCLUDE: lamp-to-luminaire geometry, number of angles, the angles, the multiplying factors
    const nT = num(rest[1]);
    if (!Number.isInteger(nT) || nT < 0 || nT > 1000) return { ok: false, message: 'The TILT block is damaged.' };
    at = 2 + nT + nT;
  }
  rest = rest.slice(at);
  if (rest.length < 13 || rest.some((x, i) => i < 13 && !Number.isFinite(num(x)))) return { ok: false, message: 'The photometric header is missing or not numeric.' };
  const [lamps, lumPer, mult, nV, nH, type] = rest.slice(0, 6).map(num);
  const watts = num(rest[12]);
  if (![nV, nH].every((n) => Number.isInteger(n) && n >= 1 && n <= 721)) return { ok: false, message: 'The number of angles is not valid.' };
  if (![1, 2, 3].includes(type)) return { ok: false, message: 'The photometric type must be 1, 2 or 3.' };
  const body = rest.slice(13).map(num);
  if (body.length < nV + nH + nV * nH || body.some((x) => !Number.isFinite(x))) return { ok: false, message: 'The angle or candela table is incomplete.' };
  const v = body.slice(0, nV), h = body.slice(nV, nV + nH);
  const inc = (a: number[]) => a.every((x, i) => i === 0 || x > a[i - 1]);
  if (!inc(v) || !inc(h)) return { ok: false, message: 'The angles must increase.' };
  const k = Number.isFinite(mult) && mult > 0 ? mult : 1;
  const cd: number[][] = [];
  for (let j = 0; j < nH; j++) {
    const row = body.slice(nV + nH + j * nV, nV + nH + (j + 1) * nV).map((x) => Math.round(Math.max(0, x) * k * 10) / 10);
    cd.push(row);
  }
  const maxCd = Math.max(...cd.flat());
  if (!(maxCd > 0)) return { ok: false, message: 'The file has no light (all candela values are zero).' };
  const profile: IesProfile = { id, name, v, h, cd, lumens: lumPer > 0 ? lumPer * Math.max(1, lamps) : 0, watts: Number.isFinite(watts) ? watts : 0, maxCd, beam: 0, field: 0, type: type as 1 | 2 | 3 };
  const prof = axisProfile(profile);
  profile.beam = spread(prof, 0.5); profile.field = spread(prof, 0.1);
  if (profile.lumens <= 0) profile.lumens = Math.round(flux(profile));
  return { ok: true, profile };
}

/** Intensity by angle from the beam axis: for type C the vertical angle (nadir = 0); averaged over the horizontal angles. Returns [angle, cd] pairs from 0 outward. */
export function axisProfile(p: IesProfile): [number, number][] {
  const avg = p.v.map((_, i) => p.cd.reduce((s, row) => s + row[i], 0) / p.cd.length);
  if (p.type === 1) return p.v.map((a, i) => [a, avg[i]] as [number, number]).filter(([a]) => a >= 0 && a <= 180);
  // types A and B measure -90..90 around the axis: fold both sides onto 0..90
  const out = new Map<number, number>();
  p.v.forEach((a, i) => { const m = Math.abs(a); out.set(m, ((out.get(m) ?? avg[i]) + avg[i]) / (out.has(m) ? 2 : 1)); });
  return [...out].sort((a, b) => a[0] - b[0]);
}

/** Intensity (cd) at `deg` from the axis, linear between table entries; 0 beyond the table. */
export function candelaAt(p: IesProfile, deg: number): number {
  const prof = axisProfile(p);
  if (!prof.length || deg < prof[0][0] || deg > prof[prof.length - 1][0]) return 0;
  let i = 0;
  while (i + 1 < prof.length && prof[i + 1][0] < deg) i++;
  const [a0, c0] = prof[i], [a1, c1] = prof[Math.min(i + 1, prof.length - 1)];
  return a1 === a0 ? c0 : c0 + ((c1 - c0) * (deg - a0)) / (a1 - a0);
}

/** Full angle (degrees) at which the profile first falls below `fraction` of its peak. */
function spread(prof: [number, number][], fraction: number): number {
  const peak = Math.max(...prof.map((x) => x[1])), limit = peak * fraction;
  const start = prof.findIndex((x) => x[1] === peak);
  for (let i = start + 1; i < prof.length; i++) {
    if (prof[i][1] <= limit) {
      const [a0, c0] = prof[i - 1], [a1, c1] = prof[i];
      return 2 * (c0 === c1 ? a1 : a0 + ((c0 - limit) * (a1 - a0)) / (c0 - c1));
    }
  }
  return 2 * prof[prof.length - 1][0];
}

/** Total light output in lumens by integrating I(a) * sin(a) * 2*pi over the angle (the profile is treated as turning round the axis). */
export function flux(p: IesProfile): number {
  const prof = axisProfile(p);
  let sum = 0;
  for (let i = 0; i + 1 < prof.length; i++) {
    const [a0, c0] = prof[i], [a1, c1] = prof[i + 1];
    const s0 = c0 * Math.sin(a0 * Math.PI / 180), s1 = c1 * Math.sin(a1 * Math.PI / 180);
    sum += ((s0 + s1) / 2) * ((a1 - a0) * Math.PI / 180);
  }
  return sum * 2 * Math.PI;
}

/** A compact light shape for the viewer: spot cone half-angle and penumbra (0..1) so the soft edge matches beam and field angles. */
export function spotShape(p: IesProfile): { angle: number; penumbra: number } {
  const half = Math.min(89, Math.max(5, p.field / 2));
  return { angle: half, penumbra: Math.min(1, Math.max(0, 1 - (p.beam / 2) / half)) };
}
