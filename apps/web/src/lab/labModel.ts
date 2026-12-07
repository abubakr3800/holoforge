/**
 * The Aura lighting-lab logic, moved out of the lab's index.html into plain functions that work on the project file
 * (`plan.lighting.raw`: { sky, ex, dim, led, mat, fx }). No DOM and no three.js here, so it is easy to test.
 *
 * What came over from the lab: the fixture types and how they are placed on the facade's stone panels (`place`, `wallSpec`,
 * `panelAt`), fit-to-panel, copy to the next panel, distribute, the 12 presets, the landscape layer, the sky list and colour
 * temperature. What did not: the 3D drag/paste interaction, VR panel, saved scenes and texture upload (see README notes).
 *
 * Fixtures keep the lab's own field names (k, x, y, z, tx, ty, tz, i, a, p, col, cct, hc, on ...) so the file still opens in the old
 * lab. Each fixture also gets a `uid` here (stripped again when exporting back to the lab file) so the 2D view can select it.
 */
import { produce } from 'immer';
import { bbox, nextId, roomRing, type Plan } from '@holoforge/plan-kernel';
import { auraLabToPlan, readFixtures } from '../import/auraLab';
import sample from '../import/fixtures/aura-lab-default-project.json';
import { D, DEFAULT_DIM, R, W, bandIndex, dimOf, levelBands } from './labDims';

// ---- file shape ------------------------------------------------------------------------------------------------

export interface Fx {
  uid?: string; k: string; x: number; y: number; z: number; tx: number; ty: number; tz: number;
  i: number; a: number; p: number; col: string; cct: number; hc: string; on: number; len: number; shape: string; ry: number;
  d?: number; face?: string; fit?: number; layer?: string; level?: string; ies?: string;
}
export interface MatState { c: string; r: number; m: number; e: string; ei: number; t?: number; tr?: number }
export interface LedState { on: number; c: string; i: number }
export interface LabDoc { sky: string; ex: number; dim: Record<string, number>; led: LedState; mat: Record<string, MatState>; fx: Fx[] }

export const BLACK = '#151515', WHITE = '#f2f2f2';
export const MAX_SPOTS = 48;
export const SKY_EXPOSURE: Readonly<Record<string, number>> = { day: 0.8, dusk: 1.05, night: 1.25 };
export const SKIES = [
  { id: 'dusk', en: 'Dusk', ar: 'غروب' }, { id: 'night', en: 'Night', ar: 'ليل' }, { id: 'day', en: 'Day', ar: 'نهار' },
] as const;
const DEFAULT_LED: Readonly<LedState> = { on: 1, c: '#ffc880', i: 3 };
export const DEFAULT_DOC = sample as unknown as LabDoc;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Read-only view of the file with every missing block filled in (never changes the file, so it is safe on frozen data). */
export function readDoc(raw: Record<string, unknown>): LabDoc {
  const sky = typeof raw.sky === 'string' ? raw.sky : 'dusk';
  return {
    sky, ex: typeof raw.ex === 'number' ? raw.ex : SKY_EXPOSURE[sky] ?? 1, dim: dimOf(raw),
    led: { ...DEFAULT_LED, ...(isObj(raw.led) ? (raw.led as Partial<LedState>) : {}) },
    mat: isObj(raw.mat) ? (raw.mat as Record<string, MatState>) : {},
    fx: Array.isArray(raw.fx) ? (raw.fx.filter(isObj) as unknown as Fx[]) : [],
  };
}

/** The file as a draft for editing: adds the blocks that are missing so they can be written to. Use only inside `store.edit`. */
export function docOf(raw: Record<string, unknown>): LabDoc {
  const d = raw as unknown as Partial<LabDoc>;
  if (typeof d.sky !== 'string') d.sky = 'dusk';
  if (typeof d.ex !== 'number') d.ex = SKY_EXPOSURE[d.sky] ?? 1;
  if (!isObj(d.dim)) d.dim = {};
  if (!isObj(d.led)) d.led = { ...DEFAULT_LED };
  if (!isObj(d.mat)) d.mat = {};
  if (!Array.isArray(d.fx)) d.fx = [];
  return d as LabDoc;
}

/** Current look of one material: the file's value over the lab's default for that material. */
export function matOf(doc: LabDoc, key: string): MatState {
  const base = (DEFAULT_DOC.mat as Record<string, MatState>)[key] ?? { c: '#888888', r: 0.5, m: 0, e: '#000000', ei: 0 };
  return { ...base, ...(doc.mat[key] ?? {}) };
}

// ---- colour temperature ----------------------------------------------------------------------------------------

/** Colour of a white light of the given temperature (Tanner Helland's approximation), as #rrggbb. */
export function kelvin(k: number): string {
  const x = k / 100;
  let r: number, g: number;
  if (x <= 66) { r = 255; g = 99.4708 * Math.log(x) - 161.1196; } else { r = 329.6987 * Math.pow(x - 60, -0.1332); g = 288.1222 * Math.pow(x - 60, -0.0755); }
  const b = x >= 66 ? 255 : x <= 19 ? 0 : 138.5177 * Math.log(x - 10) - 305.0448;
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
export const CCT_STEPS = [2200, 2700, 3000, 3500, 4000, 5000, 6500] as const;

// ---- fixture types and faces -----------------------------------------------------------------------------------

export interface FxType { en: string; ar: string; a: number; p: number; i: number; d: number }
export const FIXTURE_TYPES: Readonly<Record<string, FxType>> = {
  grazer: { en: 'Wall Grazer', ar: 'Wall Grazer', a: 20, p: 0.8, i: 3.5, d: 30 },
  washer: { en: 'Wall Washer', ar: 'Wall Washer', a: 55, p: 1, i: 2.5, d: 30 },
  uplight: { en: 'Surface uplight', ar: 'Uplight سطحي', a: 32, p: 0.7, i: 3, d: 30 },
  gup: { en: 'In-ground uplight', ar: 'Uplight أرضي مدفون', a: 28, p: 0.7, i: 3, d: 30 },
  downlight: { en: 'Downlight', ar: 'Downlight', a: 42, p: 0.6, i: 3, d: 20 },
  wup: { en: 'Wall Up', ar: 'Wall Up (أب لايت حائط)', a: 24, p: 0.8, i: 2.5, d: 14 },
  wdown: { en: 'Wall Down', ar: 'Wall Down (داون لايت حائط)', a: 24, p: 0.8, i: 2.5, d: 14 },
  updown: { en: 'Up & Down', ar: 'Up & Down', a: 22, p: 0.8, i: 2.5, d: 14 },
  strip: { en: 'LED strip (addable)', ar: 'LED Strip (قابل للإضافة)', a: 75, p: 1, i: 1.6, d: 12 },
  flood: { en: 'Floodlight', ar: 'Floodlight', a: 45, p: 0.5, i: 6, d: 60 },
  spike: { en: 'Earth spike (garden)', ar: 'Earth Spike (حديقة)', a: 25, p: 0.6, i: 4, d: 25 },
  bollard: { en: 'Landscape bollard', ar: 'Landscape Bollard', a: 70, p: 0.9, i: 2.5, d: 10 },
};
export const FACES: Readonly<Record<string, { en: string; ar: string }>> = {
  front: { en: 'Front', ar: 'أمامية' }, left: { en: 'Left', ar: 'يسار' }, right: { en: 'Right', ar: 'يمين' }, back: { en: 'Back', ar: 'خلفية' },
  garden: { en: 'Front garden', ar: 'حديقة أمامية' }, palms: { en: 'Around the palms', ar: 'حول النخيل' },
};
export const LEVEL_CHOICES = [{ id: 'both', en: 'Both floors', ar: 'الدورين' }, { id: 'hi', en: 'Upper', ar: 'العلوي' }, { id: 'lo', en: 'Lower', ar: 'السفلي' }] as const;

/** Wall-mounted types sit on the stone panels and aim along the wall. */
export const isWall = (k: string): boolean => k === 'updown' || k === 'wup' || k === 'wdown' || k === 'strip';
const spotsOf = (k: string): number => (k === 'updown' ? 2 : 1);
export const spotCount = (doc: { fx: readonly Fx[] }): number => doc.fx.reduce((n, f) => n + spotsOf(f.k), 0);

// ---- the facade's stone panels (measured by the lab from its elevation drawing) --------------------------------------

export interface Panel { x: number; w: number; y0: number; y1: number }
export type Face = 'front' | 'right' | 'back' | 'left';
interface Frame { p: [number, number, number]; ry: number; w: number; n: [number, number, number]; t: [number, number, number] }
const FD: Record<Face, Frame> = {
  front: { p: [R / 2, 0, D / 2], ry: 0, w: W - R, n: [0, 0, 1], t: [1, 0, 0] },
  right: { p: [W / 2, 0, 0], ry: Math.PI / 2, w: D, n: [1, 0, 0], t: [0, 0, -1] },
  back: { p: [0, 0, -D / 2], ry: Math.PI, w: W, n: [0, 0, -1], t: [-1, 0, 0] },
  left: { p: [-W / 2, 0, -R / 2], ry: -Math.PI / 2, w: D - R, n: [-1, 0, 0], t: [0, 0, 1] },
};
const isFace = (f: unknown): f is Face => f === 'front' || f === 'right' || f === 'back' || f === 'left';

const KK = 40.5 / 4400;
const FPR = [[54, 112, 40, 485], [260, 421, 40, 334], [536, 603, 40, 334], [659, 807, 40, 485], [967, 1030, 43, 485], [240, 386, 352, 795], [489, 545, 350, 795], [160, 224, 503, 795], [619, 691, 503, 795], [874, 1004, 503, 795],
  [1223, 1301, 42, 331], [1399, 1552, 42, 331], [1679, 1742, 42, 481], [1832, 1977, 42, 481], [2128, 2202, 42, 331], [1135, 1283, 347, 798], [1436, 1495, 350, 798], [1623, 1745, 503, 792], [1884, 1944, 507, 792], [2012, 2156, 350, 798],
  [2295, 2449, 42, 331], [2554, 2701, 42, 480], [2836, 2900, 42, 480], [3039, 3196, 42, 326], [3349, 3427, 40, 326], [2342, 2401, 350, 792], [2494, 2553, 507, 792], [2836, 2960, 505, 792], [2975, 3030, 350, 792], [3200, 3347, 350, 792],
  [3450, 3590, 40, 482], [3800, 3865, 40, 482], [3925, 3997, 40, 326], [4005, 4148, 348, 786], [3670, 3796, 500, 786], [3510, 3572, 500, 786], [4250, 4297, 45, 480], [4333, 4442, 45, 480], [4262, 4399, 500, 786]];
const YB: Record<string, [number, number]> = { b1: [4.26, 6.97], b12: [2.87, 6.97], b23: [0.02, 4.1], b3: [0.02, 2.7] };
const LB: [number, number, string][][] = [[[0.1, 0.6, 'b12']], [[0.3, 0.9, 'b12'], [0.2, 0.9, 'b3']], [[0.1, 0.8, 'b23']], [[0.15, 0.75, 'b12'], [0.25, 0.85, 'b3']],
  [[0.7, 1, 'b12'], [0.1, 0.45, 'b23'], [0.7, 0.95, 'b3']], [[0.5, 0.95, 'b12'], [0.15, 0.3, 'b12'], [0.3, 0.7, 'b3'], [0.8, 0.95, 'b3']], [[0.1, 0.5, 'b12'], [0.55, 0.9, 'b23']]];

function bayPanels(w: number, sv: number): Panel[] {
  const n = Math.round(w / 3.2), bw = w / n, out: Panel[] = [];
  for (let i = 0; i < n; i++) for (const q of LB[i % 7]) { const b = YB[q[2]]; out.push({ x: -w / 2 + i * bw + ((q[0] + q[1]) / 2) * bw, w: (q[1] - q[0]) * bw, y0: b[0] * sv, y1: b[1] * sv }); }
  return out;
}

/** Stone panels of the four faces for the given dimensions. `y0`/`y1` are heights above the ground floor level (gh). */
export function panelsOf(dim: Readonly<Record<string, number>>): Record<Face, Panel[]> {
  const sv = dim.hu / 6.97;
  const front = FPR.map((a) => ({ x: ((a[0] + a[1]) / 2 - 2240) * KK, w: (a[1] - a[0]) * KK * dim.stW, y0: ((797 - a[3]) / 108.6) * sv, y1: ((797 - a[2]) / 108.6) * sv }));
  return { front, right: bayPanels(FD.right.w, sv), back: bayPanels(FD.back.w, sv), left: bayPanels(FD.left.w, sv) };
}

export function panelAt(pn: readonly Panel[], al: number, yy: number): Panel | null {
  let best: Panel | null = null, bd = 1e9;
  for (const p of pn) {
    if (p.w < 0.3) continue;
    const px = Math.max(0, Math.abs(al - p.x) - p.w / 2), vy = yy < p.y0 ? p.y0 - yy : yy > p.y1 ? yy - p.y1 : 0, d = px * px * 4 + vy * vy;
    if (d < bd) { bd = d; best = p; }
  }
  return bd < 4 ? best : null;
}

const alOf = (face: Face, x: number, z: number): number => (x - FD[face].p[0]) * FD[face].t[0] + (z - FD[face].p[2]) * FD[face].t[2];

/** Where a wall fixture of this kind sits on a panel, where it aims, and the beam angle, range and strip length that fit the panel. */
export function wallSpec(dim: Readonly<Record<string, number>>, k: string, p: Panel): { y: number; ty: number; a: number; d: number; len: number } {
  const gh = dim.gh, pc = gh + (p.y0 + p.y1) / 2;
  let y: number, ty: number, reach: number;
  if (k === 'wup') { y = gh + p.y0 + 0.7; ty = gh + p.y1 - 0.1; reach = ty - y; }
  else if (k === 'wdown') { y = gh + p.y1 - 0.7; ty = gh + p.y0 + 0.1; reach = y - ty; }
  else if (k === 'updown') { y = pc; ty = gh + p.y1 - 0.1; reach = ty - y; }
  else { y = gh + p.y0 + dim.ledH + 0.02; ty = Math.min(gh + p.y1 - 0.1, y + 2.6); reach = ty - y; }
  reach = Math.max(0.5, reach);
  const a = k === 'strip' ? FIXTURE_TYPES.strip.a : Math.max(6, Math.min(45, (Math.atan((p.w * 0.6) / reach) * 180) / Math.PI));
  return { y, ty, a: +a.toFixed(1), d: Math.max(3, reach + 1.2), len: +(p.w * 0.96).toFixed(2) };
}

/** [offset from the wall, height, aim height] of each type's default mounting (the lab's CF table). */
function mounting(dim: Readonly<Record<string, number>>): Record<string, [number, number, number]> {
  const sf = 0.22 + dim.stT, H = dim.gh + dim.hu;
  return { grazer: [0.5, 0.2, 14], washer: [2.5, 0.2, 10], uplight: [0.9, 0.1, 9], gup: [0.5, 0.07, 10], downlight: [0.5, H - 0.4, 9], wup: [sf + 0.12, 0, 0], wdown: [sf + 0.12, 0, 0], updown: [sf + 0.12, 0, 0], strip: [sf + 0.04, 0, 0], flood: [14, 1, 9] };
}

export const PALMS: readonly [number, number, number][] = [[-W / 2 - 8, D / 2 - 2, 9], [-W / 2 - 11, D / 2 - 8, 11], [-W / 2 - 7, -2, 10], [-W / 2 - 13, -6, 8.5], [-W / 2 - 10, D / 2 + 1, 7]];
export const TREES: readonly [number, number, number][] = [[-W / 2 - 18, D / 2 - 4, 1.1], [W / 2 + 11, D / 2 - 5, 1], [W / 2 + 16, 3, 1.2], [W / 2 + 9, -10, 0.9]];

type Placed = Partial<Fx> & { pw?: number };

/** Position, aim and (for wall types) fitted beam of a new fixture. `t` runs 0..1 along the face. */
export function place(dim: Readonly<Record<string, number>>, k: string, faceIn: string, t: number, lvl?: string): Placed {
  if (k === 'spike' || k === 'bollard') {
    if (faceIn === 'palms' && k === 'spike') { const q = PALMS[Math.min(4, (t * 5) | 0)]; return { x: q[0] + 1.1, y: 0.3, z: q[1] + 0.9, tx: q[0], ty: q[2] * 0.75, tz: q[1], ry: 0 }; }
    const x = -W / 2 - 2 + t * (W + 4);
    return k === 'bollard' ? { x, y: 0.45, z: D / 2 + 4.7, tx: x, ty: 0, tz: D / 2 + 4.7, ry: 0 } : { x, y: 0.3, z: D / 2 + 6.4, tx: x, ty: 3.4, tz: D / 2 + 6.1, ry: 0 };
  }
  const face: Face = isFace(faceIn) ? faceIn : 'front';
  const f = FD[face], c = mounting(dim)[k] ?? [0.5, 0.2, 10], pn = panelsOf(dim)[face], WK = isWall(k), sv = dim.hu / 6.97, yc = dim.gh + (lvl === 'lo' ? 1.4 : 4.6) * sv;
  let al = (t - 0.5) * f.w * 0.96, y = WK ? yc : c[1], ty = WK ? (k === 'wdown' ? yc - 3 : yc + 3) : c[2], pw = 0, ex: Placed = {};
  if (k !== 'flood') {
    const cd = WK ? pn.filter((p) => dim.gh + p.y0 <= yc - 0.3 && dim.gh + p.y1 >= yc + 0.3 && p.w > 0.35) : [...new Map(pn.map((p) => [Math.round(p.x * 4), p] as const)).values()];
    cd.sort((a, b) => a.x - b.x);
    if (cd.length) {
      const u = Math.min(0.999, Math.max(0, t)) * cd.length, i = u | 0, p = cd[i];
      al = WK ? p.x : p.x + (u - i - 0.5) * p.w * 0.5; pw = p.w;
      if (WK) { const s = wallSpec(dim, k, p); y = s.y; ty = s.ty; ex = { a: s.a, d: s.d, len: s.len, fit: 1 }; }
    }
  }
  const Q = (o: number, yy: number): number[] => f.p.map((v, j) => (j === 1 ? yy : v + f.t[j] * al + f.n[j] * o));
  const a = Q(c[0], y), b = Q(0, ty);
  return { x: a[0], y: a[1], z: a[2], tx: b[0], ty: b[1], tz: b[2], ry: f.ry, pw, face, ...ex };
}

// ---- editing the file (these mutate a draft; call them inside store.edit) -----------------------------------------------

/** Adds one fixture. Returns it, or null when the 48-light limit is reached or the type is unknown. */
export function addFixture(doc: LabDoc, k: string, face: string, t: number, o: Partial<Fx> = {}, hc: string = BLACK): Fx | null {
  const T = FIXTURE_TYPES[k];
  if (!T || spotCount(doc) + spotsOf(k) > MAX_SPOTS) return null;
  const f = Object.assign({ k, cct: 3000, col: '#ffc98a', hc, i: T.i, a: T.a, p: T.p, on: 1, len: 3, shape: 'cyl' }, place(dimOf(doc), k, face, t, o.level), o) as Fx & { pw?: number };
  if (f.cct) f.col = kelvin(f.cct);
  delete f.pw;
  f.uid = nextId('f', doc.fx.map((x) => x.uid ?? ''));
  doc.fx.push(f);
  return f;
}

/** `n` fixtures spread along a face (on one floor, or on both). Returns how many were added. */
export function distribute(doc: LabDoc, k: string, face: string, n: number, o: Partial<Fx> = {}, hc: string = BLACK): number {
  const lv = o.level || 'hi';
  let added = 0;
  for (const l of lv === 'both' ? ['hi', 'lo'] : [lv]) for (let j = 0; j < n; j++) if (addFixture(doc, k, face, (j + 0.5) / n, { ...o, level: l }, hc)) added++;
  return added;
}

export function removeFixtures(doc: LabDoc, uids: readonly string[]): void {
  const gone = new Set(uids);
  doc.fx = doc.fx.filter((f) => !f.uid || !gone.has(f.uid));
}

/** Centres a wall fixture on a panel and fits its beam to the panel's width. */
export function fitToPanel(doc: LabDoc, f: Fx, p: Panel): void {
  const dim = dimOf(doc), face = f.face, c = mounting(dim)[f.k];
  if (!isFace(face) || !c) return;
  const fd = FD[face];
  let y = f.y, ty = f.ty;
  if (isWall(f.k)) { const s = wallSpec(dim, f.k, p); y = s.y; ty = s.ty; if (!f.ies) f.a = s.a; f.d = s.d; if (f.k === 'strip') f.len = s.len; }
  const Q = (o: number, yy: number): number[] => fd.p.map((v, j) => (j === 1 ? yy : v + fd.t[j] * p.x + fd.n[j] * o));
  const a = Q(c[0], y), b = Q(0, ty);
  f.x = a[0]; f.y = a[1]; f.z = a[2]; f.tx = b[0]; f.ty = b[1]; f.tz = b[2]; f.ry = fd.ry;
}

/** The panel a wall fixture is closest to, found from where it stands (null for ground fixtures or if none is near). */
export function panelOfFixture(doc: LabDoc, f: Fx): Panel | null {
  const dim = dimOf(doc);
  if (!isFace(f.face)) return null;
  return panelAt(panelsOf(dim)[f.face], alOf(f.face, f.x, f.z), f.y - dim.gh);
}

export function snapToPanel(doc: LabDoc, f: Fx): boolean {
  const p = panelOfFixture(doc, f);
  if (p) fitToPanel(doc, f, p);
  return !!p;
}

/** Copies a wall fixture onto the neighbouring panel to its left (-1) or right (+1). Returns the copy, or null if there is none. */
export function copyToNextPanel(doc: LabDoc, f: Fx, dir: -1 | 1): Fx | null {
  const dim = dimOf(doc);
  if (!isFace(f.face)) return null;
  const p = panelOfFixture(doc, f);
  if (!p) return null;
  const q = panelsOf(dim)[f.face].filter((s) => s.w > 0.3 && s !== p && s.y0 < p.y1 - 0.2 && s.y1 > p.y0 + 0.2 && (s.x - p.x) * dir > 0.01).sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
  if (!q) return null;
  const o: Partial<Fx> = { ...f }; delete o.uid;
  const n = addFixture(doc, f.k, f.face, 0.5, o, f.hc);
  if (!n) return null;
  n.face = f.face; fitToPanel(doc, n, q);
  return n;
}

/** Moves a fixture and its aim point together in the plan (metres). */
export function moveFixture(f: Fx, dx: number, dz: number): void {
  f.x += dx; f.z += dz; f.tx += dx; f.tz += dz;
}

/** The landscape layer: ground uplights on the front, spikes at the palms and in the garden, and bollards. Replaces the previous layer. */
export function addLandscape(doc: LabDoc, hc: string = BLACK): void {
  doc.fx = doc.fx.filter((f) => f.layer !== 'land');
  const o = { layer: 'land' };
  distribute(doc, 'gup', 'front', 4, { ...o, cct: 3000 }, hc);
  distribute(doc, 'spike', 'palms', 4, { ...o, cct: 3000, i: 5 }, hc);
  distribute(doc, 'bollard', 'garden', 6, { ...o, cct: 2700 }, hc);
  distribute(doc, 'spike', 'garden', 3, { ...o, cct: 3500 }, hc);
}

// ---- presets ---------------------------------------------------------------------------------------------------

export interface Preset { id: string; en: string; ar: string; apply: (doc: LabDoc) => void }
const spread = (doc: LabDoc, k: string, front: number, side: number, o: Partial<Fx>): void => {
  distribute(doc, k, 'front', front, o); distribute(doc, k, 'left', side, o); distribute(doc, k, 'right', side, o);
};
const setSky = (doc: LabDoc, name: string): void => { doc.sky = name; doc.ex = SKY_EXPOSURE[name] ?? 1; };
const setEmissive = (doc: LabDoc, key: string, ei: number): void => { doc.mat[key] = { ...matOf(doc, key), ei }; };

export const PRESETS: readonly Preset[] = [
  { id: 'strip', en: 'LED strip under the panels (original render)', ar: 'LED Strip تحت الألواح (الرندر الأصلي)', apply: (d) => { d.led.c = kelvin(2700); d.led.i = 3; } },
  { id: 'strip-fx', en: 'Linear LED strip as fixtures (both floors)', ar: 'LED Strip خطّي كـ Fixtures (الدورين)', apply: (d) => { d.led.on = 0; distribute(d, 'strip', 'front', 5, { cct: 2700, level: 'both' }); distribute(d, 'strip', 'left', 2, { cct: 2700, level: 'both' }); distribute(d, 'strip', 'right', 2, { cct: 2700, level: 'both' }); } },
  { id: 'down', en: 'Down light, wall wash (both floors)', ar: 'Down Light — غسيل نازل (الدورين)', apply: (d) => { d.led.i = 0.5; distribute(d, 'wdown', 'front', 6, { cct: 3000, level: 'both' }); distribute(d, 'wdown', 'left', 2, { cct: 3000, level: 'both' }); distribute(d, 'wdown', 'right', 2, { cct: 3000, level: 'both' }); } },
  { id: 'wall-up', en: 'Wall up light (both floors)', ar: 'Wall Up — أب لايت حائط (الدورين)', apply: (d) => { d.led.i = 0.5; distribute(d, 'wup', 'front', 5, { cct: 3000, level: 'both' }); distribute(d, 'wup', 'left', 2, { cct: 3000, level: 'both' }); distribute(d, 'wup', 'right', 2, { cct: 3000, level: 'both' }); } },
  { id: 'up', en: 'Up light, in-ground', ar: 'Up Light — أرضي مدفون', apply: (d) => { d.led.i = 0.4; distribute(d, 'gup', 'front', 10, { cct: 3500, a: 26 }); distribute(d, 'gup', 'left', 3, { cct: 3500 }); distribute(d, 'gup', 'right', 3, { cct: 3500 }); } },
  { id: 'updown', en: 'Up & Down, vertical rhythm (both floors)', ar: 'Up & Down — إيقاع رأسي (الدورين)', apply: (d) => { d.led.on = 0; distribute(d, 'updown', 'front', 4, { cct: 3000, level: 'both' }); distribute(d, 'updown', 'left', 1, { cct: 3000, level: 'both' }); distribute(d, 'updown', 'right', 1, { cct: 3000, level: 'both' }); } },
  { id: 'grazing', en: 'Dramatic wall grazing', ar: 'Wall Grazing دراماتيكي', apply: (d) => { d.led.i = 0.6; spread(d, 'grazer', 8, 3, { cct: 3000 }); } },
  { id: 'wash', en: 'Soft wall wash (4000 K)', ar: 'Wall Wash ناعم (4000K)', apply: (d) => { d.led.on = 0; spread(d, 'washer', 6, 2, { cct: 4000 }); } },
  { id: 'landscape', en: 'Garden and palms (landscape)', ar: 'حديقة + نخيل (Landscape)', apply: (d) => { d.led.i = 1; distribute(d, 'gup', 'front', 5, { cct: 2700 }); distribute(d, 'spike', 'palms', 5, { cct: 3000, i: 5 }); distribute(d, 'bollard', 'garden', 8, { cct: 2700 }); distribute(d, 'spike', 'garden', 4, { cct: 3500 }); } },
  { id: 'colour', en: 'Commercial colour', ar: 'تجاري ملوّن', apply: (d) => { setSky(d, 'night'); d.led.c = '#ff2e93'; d.led.i = 4; setEmissive(d, 'ceil', 0.45); distribute(d, 'flood', 'front', 3, { cct: 0, col: '#2e8bff' }); distribute(d, 'washer', 'left', 2, { cct: 0, col: '#8a2eff' }); } },
  { id: 'eco', en: 'Economy (dim LED only)', ar: 'اقتصادي (LED خافت فقط)', apply: (d) => { d.led.i = 0.9; setEmissive(d, 'ceil', 0.45); setEmissive(d, 'sign', 0.5); } },
  { id: 'off', en: 'All off', ar: 'إطفاء', apply: (d) => { d.led.on = 0; setEmissive(d, 'ceil', 0.12); setEmissive(d, 'intl', 0.3); setEmissive(d, 'acr', 0); setEmissive(d, 'sign', 0); } },
];

/**
 * Applies a preset the way the lab does: the scene goes back to the lab's starting look (dusk sky, default LED and materials,
 * no fixtures), then the preset adds its own lights. The building's dimensions are kept: they are your design, not a lighting scene.
 */
export function applyPreset(doc: LabDoc, id: string, hc: string = BLACK): boolean {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) return false;
  setSky(doc, 'dusk');
  doc.led = { ...DEFAULT_LED };
  doc.mat = structuredClone(DEFAULT_DOC.mat);
  doc.fx = [];
  preset.apply(doc);
  for (const f of doc.fx) f.hc = hc;
  return true;
}

// ---- dimensions and materials as the panel lists them -------------------------------------------------------------------

export interface DimItem { key: string; en: string; ar: string; min: number; max: number; step: number }
export const DIM_GROUPS: readonly { id: string; en: string; ar: string; items: readonly DimItem[] }[] = [
  { id: 'building', en: 'Building and floors', ar: 'المبنى والأدوار', items: [
    { key: 'gh', en: 'Ground floor height (m)', ar: 'ارتفاع الدور الأرضي (م)', min: 3, max: 8, step: 0.05 },
    { key: 'hu', en: 'Upper floors height (m)', ar: 'ارتفاع الأدوار العلوية (م)', min: 3, max: 14, step: 0.05 }] },
  { id: 'stone', en: 'Facade stone', ar: 'حجر الواجهة', items: [
    { key: 'stT', en: 'Slab thickness (m)', ar: 'سُمك اللوح (م)', min: 0.1, max: 0.8, step: 0.01 },
    { key: 'tile', en: 'Tile size (m)', ar: 'حجم البلاطة (م)', min: 1, max: 6, step: 0.1 },
    { key: 'stW', en: 'Slab width (ratio)', ar: 'عرض اللوح (نسبة)', min: 0.7, max: 1.1, step: 0.01 }] },
  { id: 'glass', en: 'Glass', ar: 'الزجاج', items: [{ key: 'glT', en: 'Glass thickness (m)', ar: 'سُمك الزجاج', min: 0.02, max: 0.4, step: 0.01 }] },
  { id: 'frame', en: 'Frames and mullions', ar: 'الإطارات والمولنات', items: [
    { key: 'colW', en: 'Structural column width', ar: 'عرض العمود الإنشائي', min: 0.1, max: 0.9, step: 0.01 },
    { key: 'colD', en: 'Column depth', ar: 'عمق العمود', min: 0.2, max: 1.2, step: 0.01 },
    { key: 'mulW', en: 'Thin mullion width', ar: 'عرض القواطع الرفيعة', min: 0.02, max: 0.25, step: 0.01 },
    { key: 'hdrH', en: 'Ground floor beam height', ar: 'ارتفاع بيم الدور الأرضي', min: 0.3, max: 1.8, step: 0.01 },
    { key: 'parH', en: 'Parapet height', ar: 'ارتفاع الباراپيت', min: 0.3, max: 1.8, step: 0.01 }] },
  { id: 'corten', en: 'Corten / columns / entrance', ar: 'كورتن / أعمدة / المدخل', items: [
    { key: 'cW', en: 'Corten column width', ar: 'عرض عمود الكورتن', min: 0.3, max: 1.4, step: 0.01 },
    { key: 'cD', en: 'Corten column depth', ar: 'عمق عمود الكورتن', min: 0.3, max: 1.6, step: 0.01 },
    { key: 'pW', en: 'Entrance opening width', ar: 'عرض فتحة المدخل', min: 3, max: 10, step: 0.1 },
    { key: 'pD', en: 'Entrance depth (projection)', ar: 'عمق المدخل (بروز)', min: 1, max: 4, step: 0.1 },
    { key: 'pT', en: 'Entrance wall thickness', ar: 'سُمك جدران المدخل', min: 0.4, max: 2, step: 0.05 },
    { key: 'pH', en: 'Entrance height above ground floor', ar: 'ارتفاع المدخل فوق الدور الأرضي', min: -1, max: 3, step: 0.05 }] },
  { id: 'sign', en: 'Shop signs', ar: 'لوحات المحلات', items: [
    { key: 'sgH', en: 'Sign height', ar: 'ارتفاع اللوحة', min: 0.3, max: 1.5, step: 0.01 },
    { key: 'sgY', en: 'Mounting height', ar: 'ارتفاع التركيب', min: 1.5, max: 4.5, step: 0.05 }] },
  { id: 'acr', en: 'Acrylic letters', ar: 'حروف الأكريليك', items: [
    { key: 'acS', en: 'Letter size', ar: 'حجم الحروف', min: 0.4, max: 2.2, step: 0.05 },
    { key: 'acY', en: 'Letter height', ar: 'ارتفاع الحروف', min: 2.5, max: 5, step: 0.05 }] },
  { id: 'shop', en: 'Shops', ar: 'المحلات', items: [{ key: 'shD', en: 'Shop depth', ar: 'عمق المحل', min: 3, max: 9, step: 0.1 }] },
  { id: 'mez', en: 'Mezzanine', ar: 'الميزانين', items: [
    { key: 'mzY', en: 'Mezzanine height', ar: 'ارتفاع الميزانين', min: 2.2, max: 4.2, step: 0.05 },
    { key: 'mzD', en: 'Mezzanine depth', ar: 'عمق الميزانين', min: 3, max: 10, step: 0.1 }] },
  { id: 'intl', en: 'Interior linear fixtures', ar: 'كشافات الداخل', items: [{ key: 'inL', en: 'Interior fixture length', ar: 'طول الكشاف الداخلي', min: 1, max: 5, step: 0.1 }] },
  { id: 'led', en: 'LED strip', ar: 'LED Strip', items: [
    { key: 'ledH', en: 'Strip thickness', ar: 'سُمك الشريط', min: 0.02, max: 0.25, step: 0.01 },
    { key: 'glH', en: 'Glow height', ar: 'ارتفاع التوهج', min: 0.4, max: 3.5, step: 0.05 }] },
];
// Sanity check at load time: every slider key has a default (catches a typo in the table above immediately).
for (const g of DIM_GROUPS) for (const it of g.items) if (!(it.key in DEFAULT_DIM)) throw new Error(`unknown dimension ${it.key}`);

export const MATERIALS: readonly { key: string; en: string; ar: string }[] = [
  { key: 'stone', en: 'Facade stone (tiles)', ar: 'حجر الواجهة (بلاطات)' }, { key: 'glass', en: 'Glass', ar: 'الزجاج' },
  { key: 'frame', en: 'Frames and mullions', ar: 'الإطارات والمولنات' }, { key: 'corten', en: 'Corten / columns', ar: 'كورتن / أعمدة' },
  { key: 'ground', en: 'Wet asphalt', ar: 'الأسفلت المبلول' }, { key: 'sign', en: 'Shop signs', ar: 'لوحات المحلات' },
  { key: 'acr', en: 'Illuminated acrylic letters', ar: 'حروف الأكريليك المضيئة' }, { key: 'shop', en: 'Shop backdrop', ar: 'خلفية المحلات' },
  { key: 'ceil', en: 'Interior ceilings', ar: 'أسقف الداخل' }, { key: 'intl', en: 'Interior linear fixtures', ar: 'كشافات الداخل الخطية' },
  { key: 'mez', en: 'Mezzanine', ar: 'ميزانين' }, { key: 'side', en: 'Side pavement', ar: 'الرصيف الجانبي' },
  { key: 'line', en: 'Street markings', ar: 'خطوط الشارع' }, { key: 'bed', en: 'Garden soil', ar: 'تربة الحديقة' },
  { key: 'gab', en: 'Garden edge stones', ar: 'حجارة حواف الحديقة' }, { key: 'trunk', en: 'Palm and tree trunks', ar: 'جذوع النخيل والشجر' },
];

// ---- keeping the plan in step with the file ------------------------------------------------------------------------------

/** True when the plan is an Aura scene whose three levels L0..L2 follow the facade's floors. */
export const isLabLevels = (plan: Plan): boolean => !!plan.lighting && plan.levels.length === 3 && plan.levels.every((l, i) => l.id === `L${i}`);

export const fixturesOf = (plan: Plan): Fx[] => (plan.lighting ? readDoc(plan.lighting.raw).fx : []);

/** The fixtures that belong on one level (by their height); when the plan has no lab levels, all of them. */
export function fixturesOnLevel(plan: Plan, levelId: string): Fx[] {
  const all = fixturesOf(plan);
  if (!plan.lighting || !isLabLevels(plan)) return all;
  const bands = levelBands(dimOf(plan.lighting.raw)), idx = plan.levels.findIndex((l) => l.id === levelId);
  return all.filter((f) => bandIndex(bands, f.y) === idx);
}

/** The level a fixture sits on, so a click on it in a list can switch the plan to that floor. */
export function levelIdOfFixture(plan: Plan, f: Fx): string | undefined {
  if (!plan.lighting || !isLabLevels(plan)) return undefined;
  return plan.levels[bandIndex(levelBands(dimOf(plan.lighting.raw)), f.y)]?.id;
}

/** Things drawn in the plan to help place lights: the mezzanine deck, the entrance portal sides, palms and trees (ground level). */
export function planContext(dim: Readonly<Record<string, number>>): { mezzanine: [number, number][]; portal: [number, number][][]; palms: [number, number][]; trees: [number, number][] } {
  const zb = D / 2 - 0.4, za = zb - dim.mzD, xm = (W - 3) / 2, px = dim.pW / 2, z0 = D / 2 - 0.2, z1 = z0 + dim.pD;
  const side = (x0: number, x1: number): [number, number][] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  return {
    mezzanine: [[-xm, za], [xm, za], [xm, zb], [-xm, zb]],
    portal: [side(-px - dim.pT, -px), side(px, px + dim.pT)],
    palms: PALMS.map((p) => [p[0], p[1]] as [number, number]), trees: TREES.map((p) => [p[0], p[1]] as [number, number]),
  };
}

/**
 * Brings the plan's derived data back in line with the file after an edit: the sky, exposure and light list the 3D view draws,
 * and the heights of the three levels (they follow the ground and upper floor heights unless a room's height was changed by hand).
 */
export function syncLighting(plan: Plan): void {
  const l = plan.lighting;
  if (!l) return;
  const doc = readDoc(l.raw);
  l.sky = doc.sky; l.exposure = doc.ex;
  l.fixtures = readFixtures(l.raw);
  if (!isLabLevels(plan)) return;
  const bands = levelBands(doc.dim);
  plan.levels.forEach((lv, i) => {
    const old = lv.height - lv.slab, h = bands[i].y1 - bands[i].y0;
    for (const r of lv.rooms) if (Math.abs(r.height - old) < 1e-6) r.height = Math.max(h - lv.slab, 0.5);
    lv.height = Math.max(h, lv.slab + 0.5);
  });
}

/** Gives every fixture a `uid` (needed to select it). Returns true if it changed anything. */
export function ensureUids(plan: Plan): boolean {
  const raw = plan.lighting?.raw;
  if (!raw || !Array.isArray(raw.fx)) return false;
  const list = raw.fx as Record<string, unknown>[];
  if (list.every((f) => !isObj(f) || typeof f.uid === 'string')) return false;
  const used = list.map((f) => (isObj(f) && typeof f.uid === 'string' ? f.uid : ''));
  for (const f of list) if (isObj(f) && typeof f.uid !== 'string') { const id = nextId('f', used); f.uid = id; used.push(id); }
  return true;
}

/**
 * A project imported before the three levels existed is one level with the one 44 x 26 m room. If nothing has been drawn on it,
 * it is rebuilt as the three floors (the lab file inside is kept, so lights and settings stay). Anything else is left alone.
 */
function migrateLevels(plan: Plan): Plan {
  if (!plan.lighting || plan.levels.length !== 1) return plan;
  const lv = plan.levels[0];
  if (lv.rooms.length !== 1 || lv.openings.length || lv.stairs.length || lv.props.length) return plan;
  const ring = roomRing(plan, lv.rooms[0]);
  if (!ring) return plan;
  const b = bbox(ring);
  if (Math.abs(b.maxX - b.minX - W) > 1e-6 || Math.abs(b.maxZ - b.minZ - D) > 1e-6) return plan;
  const next = auraLabToPlan(structuredClone(plan.lighting.raw));
  next.wallThickness = plan.wallThickness;
  if (plan.player) next.player = plan.player;
  return next;
}

/** A plan that is ready for the lab panel: old single-level scenes become three levels, and every fixture gets an id (no undo step). */
export function prepareLab(input: Plan): Plan {
  const plan = migrateLevels(input);
  if (!plan.lighting || !Array.isArray(plan.lighting.raw.fx)) return plan;
  const needs = (plan.lighting.raw.fx as unknown[]).some((f) => isObj(f) && typeof f.uid !== 'string');
  return needs ? produce(plan, (d) => { ensureUids(d); }) : plan;
}
