/**
 * IES photometry (LM-63) -> a spot cone, as the lab did it.
 * The curve is reduced to the beam angle (where intensity falls to 50 %) and the field angle (10 %),
 * which become the spot's `angle` and `penumbra` (edge softness). Complex curves such as batwing are only approximated.
 */
export interface IesData { name: string; th: number[]; n: number[]; pk: number; lum: number; watts: number; t50: number; t10: number; a: number; p: number }

export function parseIES(txt: string, name: string): IesData {
  const L = txt.split(/\r?\n/);
  const i = L.findIndex((l) => /^\s*TILT/i.test(l));
  if (i < 0) throw new Error('no TILT line');
  const tl = L[i].toUpperCase();
  const tk = L.slice(i + 1).join(' ').split(/[\s,]+/).filter((x) => x !== '').map(Number);
  let t = 0;
  if (tl.includes('INCLUDE')) { t = 1; const n = tk[t++]; t += 2 * n; }
  t++; // number of lamps
  const lum = tk[t++], mul = tk[t++], nv = tk[t++], nh = tk[t++];
  t += 5; // photometric type, units, width, length, height
  t += 2; // ballast factor, future use
  const watts = tk[t++];
  const va = tk.slice(t, t + nv); t += nv;
  t += nh; // the horizontal angles themselves are not needed: the curve is averaged around the axis
  const c = va.map((_, j) => { let a = 0; for (let k = 0; k < nh; k++) a += tk[t + k * nv + j] * (mul || 1); return a / nh; });
  if (!nv || c.some((v) => !isFinite(v))) throw new Error('bad candela table');
  let pj = 0;
  c.forEach((v, j) => { if (v > c[pj]) pj = j; });
  const ax = va[0] <= 1 ? 0 : pj, axv = va[ax], pk = c[ax] || c[pj];
  let ix = va.map((_, j) => j).filter((j) => va[j] >= axv);
  if (ix.length < 2) ix = va.map((_, j) => j).filter((j) => va[j] <= axv);
  const th = ix.map((j) => Math.abs(va[j] - axv)), nn = ix.map((j) => c[j] / pk);
  const o = th.map((_, j) => j).sort((a, b) => th[a] - th[b]);
  const T = o.map((j) => th[j]), N = o.map((j) => nn[j]);
  const ang = (f: number): number => {
    for (let j = 1; j < T.length; j++) if (N[j] <= f) { const q = (N[j - 1] - f) / (N[j - 1] - N[j] || 1); return T[j - 1] + q * (T[j] - T[j - 1]); }
    return T[T.length - 1];
  };
  const t50 = ang(0.5), t10 = ang(0.1);
  const a = Math.max(5, Math.min(85, t10)), inn = Math.max(0, Math.min(a * 0.95, 2 * t50 - t10));
  return { name, th: T, n: N, pk, lum, watts, t50, t10, a: +a.toFixed(1), p: +(1 - inn / a).toFixed(2) };
}
