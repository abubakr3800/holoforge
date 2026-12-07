/**
 * Statue Lab project files  ->  Holoforge environments (and back).
 *
 * A Statue Lab file looks like { v: 1, G: {...globals}, M: [...], T: [...], L: [...], R: [...planes] }.
 * `R` holds the room surfaces: each has a visibility flag, a position `p`, an Euler rotation `q` (radians, XYZ), a scale `s`
 * and a material `mt` { c: colour, r: roughness, m: metalness, t: texture, p: ? }. `G.rh` is the room height in metres.
 * Only R and G are understood today. M, T and L (empty in the sample) are carried through untouched.
 *
 * The file does not store how big each plane is, only where it sits. We work it out from the layout (see `extentOf`):
 *   width  = twice the distance of the side walls from the centre   (12 m when there are none)
 *   depth  = twice the distance of the back wall from the centre    (4 m when there is none)
 *   height = G.rh
 * Pure functions, no DOM: safe to test in node.
 */
import { VertexIndex, createRoom, setFinish, createEmptyPlan, type LabEnvironment, type LabPlane, type Plan } from '@holoforge/plan-kernel';

export const DEFAULT_WIDTH = 12, DEFAULT_DEPTH = 4, DEFAULT_HEIGHT = 3;

type V3 = [number, number, number];
interface RawPlane { vis?: unknown; p?: unknown; q?: unknown; s?: unknown; mt?: Record<string, unknown> }
export interface StatueLabFile { v: number; G: Record<string, unknown>; M?: unknown[]; T?: unknown[]; L?: unknown[]; R: RawPlane[] }

const num = (x: unknown, fallback: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);
const vec3 = (x: unknown, fallback: V3): V3 => (Array.isArray(x) && x.length >= 3 ? [num(x[0], fallback[0]), num(x[1], fallback[1]), num(x[2], fallback[2])] : [...fallback]);
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const hex = (x: unknown, fallback: string): string => (typeof x === 'string' && /^#[0-9a-fA-F]{6}$/.test(x) ? x.toLowerCase() : fallback);

/** True when the value looks like a Statue Lab project (the shape, not every detail). */
export function isStatueLab(x: unknown): x is StatueLabFile {
  const f = x as StatueLabFile;
  return !!f && typeof f === 'object' && typeof f.v === 'number' && !!f.G && typeof f.G === 'object' && !Array.isArray(f.G) && Array.isArray(f.R);
}

/** Where a plane faces, from its rotation (Euler XYZ). A plane's own normal is +Z. */
function normalOf([x, y, z]: V3): V3 {
  // rotation matrix column for +Z with order XYZ: R = Rx * Ry * Rz, applied to (0,0,1)
  const sx = Math.sin(x), cx = Math.cos(x), sy = Math.sin(y), cy = Math.cos(y);
  void z; // spinning around its own normal does not change where it faces
  return [sy, -sx * cy, cx * cy];
}

export function surfaceOf(q: V3): LabPlane['surface'] {
  const [, ny] = normalOf(q);
  return ny > 0.7 ? 'floor' : ny < -0.7 ? 'ceiling' : 'wall';
}

/** Room size from the layout of the planes (see the file header). */
export function extentOf(planes: { surface: LabPlane['surface']; p: V3; q: V3 }[], height: number): { width: number; depth: number; height: number } {
  const walls = planes.filter((pl) => pl.surface === 'wall');
  const facing = (pl: { q: V3 }) => normalOf(pl.q);
  const side = walls.filter((w) => Math.abs(facing(w)[0]) > Math.abs(facing(w)[2]));
  const end = walls.filter((w) => Math.abs(facing(w)[2]) >= Math.abs(facing(w)[0]));
  const width = side.length ? 2 * Math.max(...side.map((w) => Math.abs(w.p[0]))) : DEFAULT_WIDTH;
  const depth = end.length ? 2 * Math.max(...end.map((w) => Math.abs(w.p[2]))) : DEFAULT_DEPTH;
  return { width: Math.max(width, 0.5), depth: Math.max(depth, 0.5), height };
}

/** Reads a Statue Lab file into the normalised `lab` block. Throws if the file is not a Statue Lab project. */
export function readStatueLab(file: unknown): LabEnvironment {
  if (!isStatueLab(file)) throw new Error('not a statue lab file');
  const height = Math.max(num(file.G.rh, DEFAULT_HEIGHT), 0.1);
  const base = file.R.map((r) => {
    const q = vec3(r?.q, [0, 0, 0]);
    return { raw: r ?? {}, p: vec3(r?.p, [0, 0, 0]), q, surface: surfaceOf(q) };
  });
  const ext = extentOf(base, height);
  const planes: LabPlane[] = base.map(({ raw, p, q, surface }) => {
    const s = vec3(raw.s, [1, 1, 1]);
    const mt = raw.mt ?? {};
    const [nx] = normalOf(q);
    const size: [number, number] = surface === 'wall' ? [Math.abs(nx) > 0.7 ? ext.depth : ext.width, ext.height] : [ext.width, ext.depth];
    return {
      surface, visible: raw.vis !== false, p, q, s, size,
      color: hex(mt.c, '#cccccc'), roughness: clamp01(num(mt.r, 0.85)), metalness: clamp01(num(mt.m, 0)), texture: typeof mt.t === 'string' ? mt.t : null,
    };
  });
  return { source: 'statue-lab/1', width: ext.width, depth: ext.depth, height, planes, globals: { ...file.G }, models: file.M ?? [], textures: file.T ?? [], lights: file.L ?? [] };
}

/** A Holoforge environment for a Statue Lab file: one room of the lab's size (so the plan, walk and export tools work) plus the lab planes for the 3D view. */
export function statueLabToPlan(file: unknown): Plan {
  const lab = readStatueLab(file);
  const plan = createEmptyPlan();
  const level = plan.levels[0];
  level.height = lab.height + level.slab;
  const hw = lab.width / 2, hd = lab.depth / 2;
  const made = createRoom(plan, new VertexIndex(plan.vertices), level.id, {
    points: [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]], height: lab.height, name: { en: 'Statue Lab', ar: 'مختبر التماثيل' },
  });
  if (!made.ok) throw new Error('could not build the room');
  // The room's own finishes follow the first plane of each kind, so the plan, the walk view and the GLB export look right too.
  for (const surface of ['floor', 'wall', 'ceiling'] as const) {
    const src = lab.planes.find((p) => p.surface === surface);
    if (src) setFinish(plan, [made.room.id], surface, { color: src.color, roughness: src.roughness, texture: 'none' });
  }
  plan.lab = lab;
  return plan;
}

/** Back to a Statue Lab file (G, M, T, L as they were; R rebuilt from the planes). */
export function planToStatueLab(plan: Plan): StatueLabFile | null {
  const lab = plan.lab;
  if (!lab) return null;
  return {
    v: 1, G: { ...lab.globals, rh: lab.height }, M: lab.models, T: lab.textures, L: lab.lights,
    R: lab.planes.map((p) => ({ vis: p.visible, p: [...p.p], q: [...p.q], s: [...p.s], mt: { c: p.color, r: p.roughness, m: p.metalness, t: p.texture, p: 1 } })),
  };
}
