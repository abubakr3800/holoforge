/**
 * Light fixtures: stored as ROWS OF NUMBERS (not objects), grouped by type, with a short list of types and groups.
 *
 * PURPOSE: thousands of fixtures must stay cheap to store, edit, undo and draw. A fixture is one array of 13 numbers (columns below); the
 * type (shape, size, lumens, beam, IES) lives once in `types` and the row only holds the type's index. The viewer draws every fixture of a
 * type with ONE instanced mesh (one draw call per type, however many fixtures), and lights only the few fixtures that matter right now
 * (see `lightSources`), merging far ones into clusters. Groups switch on/off and dim many fixtures with one number.
 * COLUMNS: id, type index, level index, x, z, h, mount, pan, tilt, rgb, dim, on, group.
 *   mount: 0 floor (h = height of the light above the floor), 1 wall (h above the floor), 2 ceiling (h = drop below the ceiling), 3 pendant (h = cable length).
 *   pan: degrees in the plan from +x toward +z. tilt: degrees from straight down (0 = down, 90 = horizontal, 180 = up).
 *   rgb: colour multiplier 0xRRGGBB (white = no change). dim: 0..2 (1 = rated output). on: 1 or 0. group: 0 = none, else a group id.
 * INVARIANT: ids are unique and never reused; every row has exactly 13 finite numbers; type/level/group indexes exist.
 * WHY IT IS FAST: rows are plain numbers (immer patches for undo are tiny), type and level lookups are array indexes, selection of the lights is
 * O(n) with a fixed-size result, and clustering is a hash by grid cell.
 * HOW TO TEST: test/fixtures.test.ts.
 */
import type { Id, LName, Plan } from './model';
import { findLevel, nextId, roomRing } from './plan';
import { levelElevation } from './levels';
import { pointInPolygon } from './geometry/polygon';
import type { EditResult } from './edit';
import type { Issue } from './rooms';
import { axisProfile, spotShape, type IesProfile } from './ies';

export const F = { id: 0, t: 1, lvl: 2, x: 3, z: 4, h: 5, mount: 6, pan: 7, tilt: 8, rgb: 9, dim: 10, on: 11, grp: 12 } as const;
export const FIXTURE_COLS = 13;
export const MOUNT = { floor: 0, wall: 1, ceiling: 2, pendant: 3 } as const;
export type Mount = 0 | 1 | 2 | 3;

export interface FixtureType {
  id: Id; name: LName;
  shape: 'cyl' | 'box' | 'sphere';
  /** A GLB body in `plan.models` that replaces the simple shape. Upright, lit face down. */
  model?: Id;
  /** Degrees (x, y, z) that stand the model upright; turns the body only, never the light. */
  modelRot?: [number, number, number];
  /** Body size in metres: x, y (along the axis), z. */
  size: [number, number, number];
  /** Lights in all directions (a bulb) instead of a cone. */
  omni: boolean;
  lumens: number; watts: number; cct: number;
  /** Full beam angle in degrees when there is no IES file. */
  beam: number;
  /** An IES profile in `plan.ies`. It replaces `beam` and the intensity shape. */
  ies?: Id;
  mount: Mount; h: number; tilt: number;
}
export interface FixtureGroup { id: number; name: string; on: boolean; dim: number }
export interface FixtureTable { types: FixtureType[]; groups: FixtureGroup[]; rows: number[][]; next: number }

const T = (id: string, en: string, ar: string, rest: Omit<FixtureType, 'id' | 'name'>): FixtureType => ({ id, name: { en, ar }, ...rest });
export const DEFAULT_TYPES: FixtureType[] = [
  T('downlight', 'Downlight', 'سبوت غاطس', { shape: 'cyl', size: [0.12, 0.05, 0.12], omni: false, lumens: 900, watts: 12, cct: 3000, beam: 60, mount: 2, h: 0, tilt: 0 }),
  T('spot', 'Adjustable spot', 'سبوت متحرك', { shape: 'cyl', size: [0.08, 0.14, 0.08], omni: false, lumens: 1200, watts: 15, cct: 3000, beam: 36, mount: 2, h: 0, tilt: 25 }),
  T('panel', 'LED panel 60×60', 'بانيل ٦٠×٦٠', { shape: 'box', size: [0.6, 0.03, 0.6], omni: false, lumens: 3600, watts: 36, cct: 4000, beam: 110, mount: 2, h: 0, tilt: 0 }),
  T('pendant', 'Pendant globe', 'نجفة معلقة', { shape: 'sphere', size: [0.3, 0.3, 0.3], omni: true, lumens: 800, watts: 9, cct: 2700, beam: 360, mount: 3, h: 0.8, tilt: 0 }),
  T('sconce', 'Wall sconce', 'أباجورة حائط', { shape: 'box', size: [0.12, 0.2, 0.08], omni: false, lumens: 500, watts: 7, cct: 2700, beam: 90, mount: 1, h: 2, tilt: 180 }),
  T('floor', 'Floor lamp', 'أباجورة أرضية', { shape: 'cyl', size: [0.25, 0.3, 0.25], omni: true, lumens: 800, watts: 9, cct: 2700, beam: 360, mount: 0, h: 1.4, tilt: 0 }),
];

/** The table of a plan, created with the default types the first time something needs it. */
export function ensureFixtures(plan: Plan): FixtureTable {
  plan.fixtures ??= { types: DEFAULT_TYPES.map((t) => ({ ...t, name: { ...t.name }, size: [...t.size] as [number, number, number] })), groups: [], rows: [], next: 1 };
  return plan.fixtures;
}
export const fixtureCount = (plan: Plan): number => plan.fixtures?.rows.length ?? 0;
const issue = (message: string): Issue => ({ code: 'fixture.invalid', severity: 'error', message });
const bad = (message: string): EditResult => ({ ok: false, issues: [issue(message)] });
export const fixtureSelectionId = (id: number): Id => `fx:${id}`;
export const parseFixtureId = (sel: Id): number | null => { const m = /^fx:(\d+)$/.exec(sel); return m ? Number(m[1]) : null; };

export interface FixtureInput { type: number; level: number; x: number; z: number; h?: number; mount?: Mount; pan?: number; tilt?: number; rgb?: number; dim?: number; on?: boolean; group?: number }

/** Validates a row's numbers; returns the reason or null. */
export function rowProblem(plan: Plan, row: readonly number[]): string | null {
  const tab = plan.fixtures;
  if (!tab || row.length !== FIXTURE_COLS || row.some((n) => !Number.isFinite(n))) return 'A fixture needs 13 numbers.';
  if (!tab.types[row[F.t]]) return 'That fixture type does not exist.';
  if (!plan.levels[row[F.lvl]]) return 'That level does not exist.';
  if (![0, 1, 2, 3].includes(row[F.mount])) return 'Mount must be floor, wall, ceiling or pendant.';
  if (row[F.h] < -2 || row[F.h] > 100) return 'Height must be between -2 m and 100 m.';
  if (row[F.tilt] < 0 || row[F.tilt] > 180) return 'Tilt must be between 0 and 180 degrees.';
  if (row[F.dim] < 0 || row[F.dim] > 2) return 'Dimming must be between 0 and 2.';
  if (row[F.grp] !== 0 && !tab.groups.some((g) => g.id === row[F.grp])) return 'That group does not exist.';
  return null;
}

/** Adds one fixture. The type supplies mount, height and tilt unless given. */
export function addFixture(plan: Plan, input: FixtureInput): EditResult & { id?: number } {
  const tab = ensureFixtures(plan), type = tab.types[input.type];
  if (!type) return bad('That fixture type does not exist.');
  const row = [tab.next, input.type, input.level, input.x, input.z, input.h ?? type.h, input.mount ?? type.mount, input.pan ?? 0, input.tilt ?? type.tilt, input.rgb ?? 0xffffff, input.dim ?? 1, input.on === false ? 0 : 1, input.group ?? 0];
  const why = rowProblem(plan, row);
  if (why) return bad(why);
  tab.rows.push(row); tab.next++;
  return { ok: true, warnings: [], id: row[F.id] };
}

/** Adds a regular grid of fixtures inside a rectangle of a level (rows x cols). The result is as many rows: use it to light a big room in one step. */
export function addFixtureGrid(plan: Plan, base: FixtureInput, rect: { x0: number; z0: number; x1: number; z1: number }, nx: number, nz: number): EditResult & { ids?: number[] } {
  if (!(Number.isInteger(nx) && Number.isInteger(nz) && nx >= 1 && nz >= 1 && nx * nz <= 5000)) return bad('A grid needs 1 to 5000 fixtures.');
  const ids: number[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const r = addFixture(plan, { ...base, x: rect.x0 + ((i + 0.5) * (rect.x1 - rect.x0)) / nx, z: rect.z0 + ((j + 0.5) * (rect.z1 - rect.z0)) / nz });
    if (!r.ok) return r;
    ids.push(r.id!);
  }
  return { ok: true, warnings: [], ids };
}

export const findRow = (plan: Plan, id: number): number[] | undefined => plan.fixtures?.rows.find((r) => r[F.id] === id);

/** Changes some columns of some fixtures. Everything is checked first; a refused edit changes nothing. */
export function updateFixtures(plan: Plan, ids: readonly number[], patch: Partial<FixtureInput>): EditResult {
  const tab = plan.fixtures;
  if (!tab) return bad('There are no fixtures.');
  const rows = ids.map((id) => findRow(plan, id));
  if (rows.some((r) => !r)) return bad('A fixture to edit no longer exists.');
  const next = rows.map((r) => {
    const c = [...r!];
    if (patch.type !== undefined) c[F.t] = patch.type;
    if (patch.level !== undefined) c[F.lvl] = patch.level;
    if (patch.x !== undefined) c[F.x] = patch.x;
    if (patch.z !== undefined) c[F.z] = patch.z;
    if (patch.h !== undefined) c[F.h] = patch.h;
    if (patch.mount !== undefined) c[F.mount] = patch.mount;
    if (patch.pan !== undefined) c[F.pan] = patch.pan;
    if (patch.tilt !== undefined) c[F.tilt] = patch.tilt;
    if (patch.rgb !== undefined) c[F.rgb] = patch.rgb;
    if (patch.dim !== undefined) c[F.dim] = patch.dim;
    if (patch.on !== undefined) c[F.on] = patch.on ? 1 : 0;
    if (patch.group !== undefined) c[F.grp] = patch.group;
    return c;
  });
  for (const c of next) { const why = rowProblem(plan, c); if (why) return bad(why); }
  rows.forEach((r, i) => { for (let k = 0; k < FIXTURE_COLS; k++) r![k] = next[i][k]; });
  return { ok: true, warnings: [] };
}

/** Moves fixtures by a plan offset (the same for all). */
export function moveFixtures(plan: Plan, ids: readonly number[], dx: number, dz: number): EditResult {
  const rows = ids.map((id) => findRow(plan, id));
  if (rows.some((r) => !r)) return bad('A fixture to move no longer exists.');
  for (const r of rows) { r![F.x] += dx; r![F.z] += dz; }
  return { ok: true, warnings: [] };
}

export function removeFixtures(plan: Plan, ids: readonly number[]): EditResult {
  const tab = plan.fixtures;
  if (!tab) return bad('There are no fixtures.');
  const gone = new Set(ids);
  tab.rows = tab.rows.filter((r) => !gone.has(r[F.id]));
  return { ok: true, warnings: [] };
}

/** Copies fixtures and moves the copies by an offset; returns the new ids. */
export function duplicateFixtures(plan: Plan, ids: readonly number[], dx = 0.5, dz = 0.5): EditResult & { ids?: number[] } {
  const tab = plan.fixtures;
  if (!tab) return bad('There are no fixtures.');
  const out: number[] = [];
  for (const id of ids) { const r = findRow(plan, id); if (!r) continue; const c = [...r]; c[F.id] = tab.next++; c[F.x] += dx; c[F.z] += dz; tab.rows.push(c); out.push(c[F.id]); }
  return { ok: true, warnings: [], ids: out };
}

// ---- types, groups, IES ----------------------------------------------------------------------------------------

export function addFixtureType(plan: Plan, base: Partial<FixtureType> & { name: LName }): EditResult & { index?: number } {
  const tab = ensureFixtures(plan);
  const id = nextId('t', tab.types.map((x) => x.id)); // unique even after a type was removed
  const t: FixtureType = { ...DEFAULT_TYPES[0], size: [...DEFAULT_TYPES[0].size] as [number, number, number], ...base, id };
  if (!(t.lumens >= 0 && t.lumens <= 200000) || !(t.beam > 0 && t.beam <= 360)) return bad('Lumens must be 0 to 200000 and the beam 1 to 360 degrees.');
  tab.types.push(t);
  return { ok: true, warnings: [], index: tab.types.length - 1 };
}

export function updateFixtureType(plan: Plan, index: number, patch: Partial<Omit<FixtureType, 'id'>>): EditResult {
  const t = plan.fixtures?.types[index];
  if (!t) return bad('That fixture type does not exist.');
  const n = { ...t, ...patch };
  if (!(n.lumens >= 0 && n.lumens <= 200000) || !(n.beam > 0 && n.beam <= 360) || !(n.cct >= 1000 && n.cct <= 20000) || n.size.some((s) => !(s > 0 && s <= 5))) return bad('A value is out of range (lumens 0-200000, beam 1-360, CCT 1000-20000 K, size 1 mm-5 m).');
  if (n.ies !== undefined && !plan.ies?.[n.ies]) return bad('That IES profile does not exist.');
  Object.assign(t, patch);
  return { ok: true, warnings: [] };
}

export function addGroup(plan: Plan, name: string): EditResult & { id?: number } {
  const tab = ensureFixtures(plan);
  const id = Math.max(0, ...tab.groups.map((g) => g.id)) + 1;
  tab.groups.push({ id, name: name.trim() || `Group ${id}`, on: true, dim: 1 });
  return { ok: true, warnings: [], id };
}
export function updateGroup(plan: Plan, id: number, patch: Partial<Omit<FixtureGroup, 'id'>>): EditResult {
  const g = plan.fixtures?.groups.find((x) => x.id === id);
  if (!g) return bad('That group does not exist.');
  if (patch.dim !== undefined && !(patch.dim >= 0 && patch.dim <= 2)) return bad('Dimming must be between 0 and 2.');
  Object.assign(g, patch);
  return { ok: true, warnings: [] };
}
export function removeGroup(plan: Plan, id: number): EditResult {
  const tab = plan.fixtures;
  if (!tab || !tab.groups.some((g) => g.id === id)) return bad('That group does not exist.');
  tab.groups = tab.groups.filter((g) => g.id !== id);
  for (const r of tab.rows) if (r[F.grp] === id) r[F.grp] = 0;
  return { ok: true, warnings: [] };
}

/** Stores a parsed IES profile in the plan (replacing one with the same id). */
export function addIesProfile(plan: Plan, profile: IesProfile): EditResult {
  if (!/^[\w-]{1,40}$/.test(profile.id)) return { ok: false, issues: [{ code: 'ies.invalid', severity: 'error', message: 'The profile id may only use letters, digits, - and _.' }] };
  plan.ies = { ...plan.ies, [profile.id]: profile };
  return { ok: true, warnings: [] };
}

// ---- the fixture library: types and the sources they share ------------------------------------------------------
//
// A type's IES profile and GLB body are stored once in the plan (`plan.ies`, `plan.models`) and any number of types point at them.
// Picking an existing source instead of uploading the same file again keeps the project small: the web app saves, sends and parses
// every stored file, so a copy per type makes the whole design heavier. Sources no type (or prop) uses are dropped.

/** Fixtures placed per type index. */
export function fixtureTypeUsage(plan: Plan): number[] {
  const tab = plan.fixtures, n = new Array<number>(tab?.types.length ?? 0).fill(0);
  for (const r of tab?.rows ?? []) if (r[F.t] < n.length) n[r[F.t]]++;
  return n;
}

const sameIes = (a: IesProfile, b: IesProfile): boolean =>
  a.type === b.type && a.v.length === b.v.length && a.h.length === b.h.length && JSON.stringify([a.v, a.h, a.cd]) === JSON.stringify([b.v, b.h, b.cd]);

/** Stores an IES profile, or reuses the identical one already in the plan (same angles and candela). Returns the id in use. */
export function storeIesProfile(plan: Plan, profile: IesProfile): EditResult & { id?: Id; reused?: boolean } {
  const same = Object.values(plan.ies ?? {}).find((x) => sameIes(x, profile));
  if (same) return { ok: true, warnings: [], id: same.id, reused: true };
  const r = addIesProfile(plan, profile);
  return r.ok ? { ...r, id: profile.id, reused: false } : r;
}

/** Drops IES profiles that no fixture type uses. */
export function collectIes(plan: Plan): void {
  if (!plan.ies) return;
  const used = new Set((plan.fixtures?.types ?? []).map((t) => t.ies).filter((x): x is Id => !!x));
  for (const id of Object.keys(plan.ies)) if (!used.has(id)) delete plan.ies[id];
  if (Object.keys(plan.ies).length === 0) delete plan.ies;
}

/** Points a type at a stored IES profile (its lumens and beam follow the file) or, with null, back to its own beam. */
export function setFixtureIes(plan: Plan, index: number, iesId: Id | null): EditResult {
  const t = plan.fixtures?.types[index];
  if (!t) return bad('That fixture type does not exist.');
  if (iesId === null) { delete t.ies; collectIes(plan); return { ok: true, warnings: [] }; }
  const p = plan.ies?.[iesId];
  if (!p) return bad('That IES profile does not exist.');
  t.ies = iesId; t.omni = false;
  if (p.lumens > 0) t.lumens = Math.min(200000, Math.round(p.lumens));
  if (p.beam > 0) t.beam = Math.min(360, Math.max(1, Math.round(p.beam * 10) / 10));
  if (p.watts > 0) t.watts = p.watts;
  collectIes(plan);
  return { ok: true, warnings: [] };
}

/** A copy of a type (same sources, nothing stored twice). Returns the new index. */
export function duplicateFixtureType(plan: Plan, index: number, name?: LName): EditResult & { index?: number } {
  const t = plan.fixtures?.types[index];
  if (!t) return bad('That fixture type does not exist.');
  const { id: _id, ...rest } = t;
  return addFixtureType(plan, { ...rest, size: [...t.size], modelRot: t.modelRot ? [...t.modelRot] : undefined, name: name ?? { en: `${t.name.en ?? t.id} (copy)`, ar: `${t.name.ar ?? t.name.en ?? t.id} (نسخة)` } });
}

/** Removes a type. Its fixtures move to `replaceWith` (an index in the list before the removal). The last type cannot go. */
export function removeFixtureType(plan: Plan, index: number, replaceWith: number): EditResult {
  const tab = plan.fixtures;
  if (!tab || !tab.types[index]) return bad('That fixture type does not exist.');
  if (tab.types.length < 2) return bad('A project keeps at least one fixture type.');
  const used = tab.rows.some((r) => r[F.t] === index);
  if (used && (replaceWith === index || !tab.types[replaceWith])) return bad('Choose another type for the fixtures of this one.');
  for (const r of tab.rows) {
    if (r[F.t] === index) r[F.t] = replaceWith;
    if (r[F.t] > index) r[F.t]--;
  }
  tab.types.splice(index, 1);
  collectIes(plan);
  if (plan.models) { // a model used by nothing any more goes too (same rule as models.ts)
    const keep = new Set([...plan.levels.flatMap((l) => l.props.map((p) => p.asset)), ...tab.types.map((t) => t.model).filter((x): x is Id => !!x)]);
    for (const id of Object.keys(plan.models)) if (!keep.has(id)) delete plan.models[id];
    if (Object.keys(plan.models).length === 0) delete plan.models;
  }
  return { ok: true, warnings: [] };
}

// ---- where a fixture is, and what it gives -------------------------------------------------------------------------

/** Ceiling height of the room under (x, z) on a level, or the level's clear height when the point is in no room. Relative to the floor. */
export function ceilingHeightAt(plan: Plan, levelIndex: number, x: number, z: number): number {
  const level = plan.levels[levelIndex];
  if (!level) return 3;
  for (const r of level.rooms) { const ring = roomRing(plan, r); if (ring && pointInPolygon([x, z], ring)) return r.height; }
  return Math.max(0.5, level.height - level.slab);
}

/** Height of the light above the ground (metres, absolute) for a row. */
export function fixtureY(plan: Plan, row: readonly number[]): number {
  const level = plan.levels[row[F.lvl]];
  if (!level) return 0;
  const base = levelElevation(plan, level.id), m = row[F.mount], h = row[F.h];
  if (m === MOUNT.ceiling || m === MOUNT.pendant) return base + ceilingHeightAt(plan, row[F.lvl], row[F.x], row[F.z]) - h;
  return base + h;
}

/** Unit vector the fixture points along (plan x, up y, plan z). */
export function fixtureAim(row: readonly number[]): [number, number, number] {
  const p = (row[F.pan] * Math.PI) / 180, t = (row[F.tilt] * Math.PI) / 180;
  return [Math.sin(t) * Math.cos(p), -Math.cos(t), Math.sin(t) * Math.sin(p)];
}

/**
 * The inverse of `fixtureAim`: the pan and tilt (degrees) that make a fixture point along `dir`. Pan is in (-180, 180], tilt in [0, 180].
 * Pointing straight up or down has no pan of its own, so `keepPan` (the fixture's current pan) is kept. Rounded to 0.01 degree.
 * Turning a light about its own axis changes nothing here: a spot is symmetric, so only the direction is stored.
 */
export function panTiltFromAim(dir: readonly [number, number, number], keepPan = 0): { pan: number; tilt: number } {
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const x = dir[0] / len, y = dir[1] / len, z = dir[2] / len;
  const tilt = (Math.acos(Math.max(-1, Math.min(1, -y))) * 180) / Math.PI;
  const flat = Math.hypot(x, z) < 1e-6;
  const pan = flat ? keepPan : (Math.atan2(z, x) * 180) / Math.PI;
  const r = (n: number) => Math.round(n * 100) / 100 + 0; // + 0 turns -0 into 0
  return { pan: r(pan), tilt: r(tilt) };
}

export interface Effective { on: boolean; dim: number }
export function effective(tab: FixtureTable, row: readonly number[]): Effective {
  const g = row[F.grp] ? tab.groups.find((x) => x.id === row[F.grp]) : undefined;
  return { on: row[F.on] === 1 && (g ? g.on : true), dim: row[F.dim] * (g ? g.dim : 1) };
}

/** Peak intensity in candela of a type as rated (with the IES file's shape when there is one) and its cone. */
export function typeOptics(plan: Plan, type: FixtureType): { cd: number; halfAngle: number; penumbra: number } {
  const ies = type.ies ? plan.ies?.[type.ies] : undefined;
  if (ies && !type.omni) {
    const scale = type.lumens > 0 && ies.lumens > 0 ? type.lumens / ies.lumens : 1;
    const { angle, penumbra } = spotShape(ies);
    // a soft distribution (beam much narrower than field) fades from the axis, not from a flat-topped core
    return { cd: ies.maxCd * scale, halfAngle: angle, penumbra: ies.beam / ies.field < 0.7 ? 1 : penumbra };
  }
  if (type.omni) return { cd: type.lumens / (4 * Math.PI), halfAngle: 90, penumbra: 1 };
  const half = Math.min(89, type.beam / 2 * 1.15); // field angle is a little wider than the beam angle
  return { cd: type.lumens / (2 * Math.PI * (1 - Math.cos(((type.beam / 2) * Math.PI) / 180))), halfAngle: half, penumbra: 0.5 };
}

/** `t` is the fixture type's index for a single fixture, -1 for a merged cluster. */
export interface LightSource { x: number; y: number; z: number; dir: [number, number, number]; cd: number; halfAngle: number; penumbra: number; omni: boolean; rgb: number; count: number; t: number }

/**
 * The lights the renderer should create right now. Real lights cost every pixel of every lit surface, so only `budget` are made:
 *  1. individual fixtures, best first (score = intensity / (1 + distance^2) from the camera), up to 75% of the budget;
 *  2. the rest are merged into CLUSTERS: fixtures of the same level and cell (default 4 m) become one light at their weighted centre with the
 *     sum of their intensities, so the total light in a big hall stays right while the light count stays fixed.
 * Fixtures that are off or dimmed to 0 give nothing. Bodies of every fixture are still drawn by the instanced meshes.
 */
export function lightSources(plan: Plan, cam: { x: number; y: number; z: number }, budget: number, cell = 4): LightSource[] {
  const tab = plan.fixtures;
  if (!tab || budget <= 0) return [];
  type Cand = { row: number[]; x: number; y: number; z: number; cd: number; optics: ReturnType<typeof typeOptics>; score: number; type: FixtureType };
  const opt = tab.types.map((t) => typeOptics(plan, t));
  const cands: Cand[] = [];
  for (const row of tab.rows) {
    const e = effective(tab, row);
    if (!e.on || e.dim <= 0) continue;
    const type = tab.types[row[F.t]], o = opt[row[F.t]];
    const y = fixtureY(plan, row), cd = o.cd * e.dim;
    const dx = row[F.x] - cam.x, dy = y - cam.y, dz = row[F.z] - cam.z;
    cands.push({ row, x: row[F.x], y, z: row[F.z], cd, optics: o, score: cd / (1 + dx * dx + dy * dy + dz * dz), type });
  }
  cands.sort((a, b) => b.score - a.score || a.row[F.id] - b.row[F.id]);
  const near = Math.min(cands.length, Math.max(1, Math.floor(budget * 0.75)));
  const out: LightSource[] = cands.slice(0, near).map((c) => ({ x: c.x, y: c.y, z: c.z, dir: fixtureAim(c.row), cd: c.cd, halfAngle: c.optics.halfAngle, penumbra: c.optics.penumbra, omni: c.type.omni, rgb: c.row[F.rgb], count: 1, t: c.row[F.t] }));
  const far = cands.slice(near);
  if (far.length === 0) return out;
  const cells = new Map<string, { sx: number; sy: number; sz: number; w: number; rgb: number; n: number }>();
  for (const c of far) {
    const key = `${c.row[F.lvl]}:${Math.floor(c.x / cell)}:${Math.floor(c.z / cell)}`;
    const k = cells.get(key) ?? { sx: 0, sy: 0, sz: 0, w: 0, rgb: c.row[F.rgb], n: 0 };
    k.sx += c.x * c.cd; k.sy += c.y * c.cd; k.sz += c.z * c.cd; k.w += c.cd; k.n++;
    cells.set(key, k);
  }
  const room = Math.max(0, budget - out.length);
  const clusters = [...cells.values()].map((k) => ({ ...k, x: k.sx / k.w, y: k.sy / k.w, z: k.sz / k.w, score: k.w / (1 + (k.sx / k.w - cam.x) ** 2 + (k.sy / k.w - cam.y) ** 2 + (k.sz / k.w - cam.z) ** 2) }))
    .sort((a, b) => b.score - a.score).slice(0, room);
  for (const k of clusters) out.push({ x: k.x, y: k.y, z: k.z, dir: [0, -1, 0], cd: k.w, halfAngle: 90, penumbra: 1, omni: true, rgb: k.rgb, count: k.n, t: -1 });
  return out;
}

/** Fixtures grouped by type index (and level), for instanced drawing: one entry per type with the list of row indexes. */
export function rowsByType(plan: Plan): Map<number, number[][]> {
  const m = new Map<number, number[][]>();
  for (const row of plan.fixtures?.rows ?? []) { const a = m.get(row[F.t]) ?? []; a.push(row); m.set(row[F.t], a); }
  return m;
}
export { axisProfile };
