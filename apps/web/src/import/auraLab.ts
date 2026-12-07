/**
 * Aura lighting-lab project files  ->  Holoforge environments (and back).
 *
 * The lab (index.html, "مختبر إضاءة واجهة أورا مول") exports { sky, ex, dim, led, mat, fx }: sky preset, exposure, building dimensions,
 * LED strip, materials and a list of fixtures { k, x, y, z, tx, ty, tz, i, a, p, col, on }. The building in that lab is a fixed
 * 44 m x 26 m footprint (W and D in its code) of height dim.gh + dim.hu, with the street side at +z.
 * We build one room of that size, keep the whole file in `plan.lighting.raw`, and let the 3D view draw the sky and the lights.
 */
import { VertexIndex, createRoom, setFinish, createEmptyPlan, type LabFixture, type Level, type Plan } from '@holoforge/plan-kernel';
import { D as LAB_D, W as LAB_W, dimOf, levelBands } from '../lab/labDims';

export const LAB_WIDTH = LAB_W, LAB_DEPTH = LAB_D;
type V3 = [number, number, number];
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const hex = (x: unknown, d: string): string => (typeof x === 'string' && /^#[0-9a-fA-F]{6}$/.test(x) ? x.toLowerCase() : d);

/** True when the value has the shape of an Aura lab project: a lab-only field (dim, mat, fx or sky) and none of the other formats' fields. */
export function isAuraLab(x: unknown): x is Obj {
  if (!isObj(x) || 'schema' in x || 'R' in x) return false;
  return Array.isArray(x.fx) || (isObj(x.dim) && typeof x.dim.gh === 'number') || (isObj(x.mat) && typeof x.sky === 'string');
}

export function readFixtures(doc: Obj): LabFixture[] {
  const list = Array.isArray(doc.fx) ? doc.fx : [];
  return list.filter(isObj).map((f) => ({
    kind: typeof f.k === 'string' ? f.k : 'flood',
    at: [num(f.x, 0), num(f.y, 0), num(f.z, 0)] as V3,
    target: [num(f.tx, num(f.x, 0)), num(f.ty, 0), num(f.tz, num(f.z, 0))] as V3,
    intensity: Math.max(num(f.i, 1), 0), angle: Math.min(Math.max(num(f.a, 30), 1), 90), penumbra: Math.min(Math.max(num(f.p, 0.5), 0), 1),
    color: hex(f.col, '#ffffff'), on: f.on === true || f.on === 1,
  }));
}

export function auraLabToPlan(doc: unknown): Plan {
  if (!isAuraLab(doc)) throw new Error('not an aura lab file');
  const plan = createEmptyPlan();
  // Three levels that follow the facade's floors (ground, first, second): each has the same 44 x 26 m room, as tall as its floor.
  const bands = levelBands(dimOf(doc));
  const slab = plan.levels[0].slab;
  plan.levels = bands.map((b): Level => ({ ...plan.levels[0], id: b.id, name: { ar: b.ar, en: b.en }, height: Math.max(b.y1 - b.y0, slab + 0.5), rooms: [], openings: [], stairs: [], props: [] }));
  const hw = LAB_WIDTH / 2, hd = LAB_DEPTH / 2, index = new VertexIndex(plan.vertices);
  const rooms: string[] = [];
  for (const level of plan.levels) {
    const made = createRoom(plan, index, level.id, { points: [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]], height: level.height - level.slab, name: { en: `Aura Mall · ${level.name.en}`, ar: `أورا مول · ${level.name.ar}` } });
    if (!made.ok) throw new Error('could not build the room');
    rooms.push(made.room.id);
  }
  const mat = isObj(doc.mat) ? doc.mat : {};
  for (const [surface, key] of [['wall', 'stone'], ['ceiling', 'ceil'], ['floor', 'ground']] as const) {
    const m = mat[key];
    if (isObj(m)) setFinish(plan, rooms, surface, { color: hex(m.c, '#cccccc'), roughness: Math.min(Math.max(num(m.r, 0.85), 0), 1), texture: 'none' });
  }
  plan.lighting = { source: 'aura-lab/1', sky: typeof doc.sky === 'string' ? doc.sky : 'dusk', exposure: num(doc.ex, 1), fixtures: readFixtures(doc), raw: structuredClone(doc) };
  return plan;
}

/** Back to the lab's own file (without the ids Holoforge gives each fixture so it can be selected). */
export function planToAuraLab(plan: Plan): Obj | null {
  if (!plan.lighting) return null;
  const raw: Obj = structuredClone(plan.lighting.raw);
  if (Array.isArray(raw.fx)) raw.fx = raw.fx.map((f) => { if (!isObj(f)) return f; const { uid: _uid, ...rest } = f; return rest; });
  return raw;
}
