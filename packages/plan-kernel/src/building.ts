/**
 * Reading a building out of a 3D model (milestone E5). The input is every triangle of the model in world metres, Y up.
 * The rules are the ones a person uses to read a section:
 *  - a big flat surface that faces up, with walls standing on it, is a FLOOR (its outline is a room);
 *  - a big flat surface that faces down, above a floor, is a CEILING (or the underside of the slab above);
 *  - walls that stand on top of such a ceiling/slab belong to the NEXT LEVEL, whose floor is the next flat surface up.
 * Flat surfaces with nothing standing on them (a roof, a table top, a stair tread) are not floors.
 * Everything here is a plain function of numbers, so it can be tested without a 3D engine.
 */
import { bbox, signedArea } from './geometry/polygon';
import { unionRings, type PolyWithHoles } from './geometry/clip';
import { VertexIndex } from './graph';
import type { Id, Level, Plan, Vec2 } from './model';
import { createRoom, defaultRoomHeight, type Issue } from './rooms';
import { nextId } from './plan';

const Y_TOL = 0.02;        // flat triangles within 2 cm of each other in height are one surface
const FLAT = 0.985;        // |normal.y| at least this = flat (about 10 degrees)
const STEEP = 0.2;         // |normal.y| at most this = a wall face
const MIN_AREA = 1.5;      // m² of floor for a room
const MIN_SIDE = 0.8;      // m, narrowest side of a room
const MIN_WALL_AREA = 4;   // m² of wall that must stand on a floor
const MIN_LEVEL_HEIGHT = 1.8;
export const MAX_TRIANGLES = 2_000_000;

export type BuildingWarning =
  | { code: 'building.noFloors' }
  | { code: 'building.tooComplex'; params: { triangles: number } }
  | { code: 'building.holesDropped'; params: { count: number } };

export interface BuildingLevel { floorY: number; height: number; slab: number; rooms: Vec2[][] }
export interface BuildingAnalysis { levels: BuildingLevel[]; wallThickness?: number; warnings: BuildingWarning[] }

interface Flat { y: number; ring: [Vec2, Vec2, Vec2]; up: boolean }
interface Wall { y0: number; y1: number; minX: number; maxX: number; minZ: number; maxZ: number; area: number }
interface Surface { y: number; polys: PolyWithHoles[]; box: { minX: number; minZ: number; maxX: number; maxZ: number } }

/** Groups flat triangles into surfaces by height and keeps the parts big enough to be a room. */
function surfaces(flats: readonly Flat[]): Surface[] {
  const sorted = [...flats].sort((a, b) => a.y - b.y);
  const out: Surface[] = [];
  let group: Flat[] = [];
  const close = () => {
    if (!group.length) return;
    const polys = unionRings(group.map((f) => f.ring)).filter((p) => {
      const area = signedArea(p.outer) + p.holes.reduce((s, h) => s + signedArea(h), 0);
      const b = bbox(p.outer);
      return area >= MIN_AREA && Math.min(b.maxX - b.minX, b.maxZ - b.minZ) >= MIN_SIDE;
    });
    if (polys.length) {
      const boxes = polys.map((p) => bbox(p.outer));
      out.push({ y: group.reduce((s, f) => s + f.y, 0) / group.length, polys, box: {
        minX: Math.min(...boxes.map((b) => b.minX)), maxX: Math.max(...boxes.map((b) => b.maxX)),
        minZ: Math.min(...boxes.map((b) => b.minZ)), maxZ: Math.max(...boxes.map((b) => b.maxZ)) } });
    }
    group = [];
  };
  for (const f of sorted) { if (group.length && f.y - group[group.length - 1].y > Y_TOL) close(); group.push(f); }
  close();
  return out;
}

const areaOf = (s: Surface): number => s.polys.reduce((t, p) => t + signedArea(p.outer) + p.holes.reduce((u, h) => u + signedArea(h), 0), 0);

/** Distance from a point to a segment. */
function pointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
}

/** The usual gap between neighbouring rooms (= wall thickness): the median of the small gaps found, or undefined. */
function wallThicknessOf(rooms: readonly Vec2[][]): number | undefined {
  const gaps: number[] = [];
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    let best = Infinity;
    for (const [from, to] of [[rooms[i], rooms[j]], [rooms[j], rooms[i]]] as const) {
      for (const p of from) for (let k = 0; k < to.length; k++) best = Math.min(best, pointSegment(p, to[k], to[(k + 1) % to.length]));
    }
    if (best > 0.02 && best <= 0.6) gaps.push(best);
  }
  if (!gaps.length) return undefined;
  gaps.sort((a, b) => a - b);
  return Math.round(gaps[Math.floor(gaps.length / 2)] * 1000) / 1000;
}

/** `tris` is x, y, z for every corner, three corners per triangle. */
export function analyzeBuilding(tris: Float32Array | readonly number[]): BuildingAnalysis {
  const warnings: BuildingWarning[] = [];
  const count = Math.floor(tris.length / 9);
  if (count > MAX_TRIANGLES) return { levels: [], warnings: [{ code: 'building.tooComplex', params: { triangles: count } }] };
  const ups: Flat[] = [], downs: Flat[] = [], walls: Wall[] = [];
  for (let i = 0; i < count; i++) {
    const o = i * 9;
    const ax = tris[o], ay = tris[o + 1], az = tris[o + 2], bx = tris[o + 3], by = tris[o + 4], bz = tris[o + 5], cx = tris[o + 6], cy = tris[o + 7], cz = tris[o + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) continue;
    const flat = Math.abs(ny) / len;
    if (flat >= FLAT) {
      if (Math.max(ay, by, cy) - Math.min(ay, by, cy) > 0.03) continue;
      (ny > 0 ? ups : downs).push({ y: (ay + by + cy) / 3, ring: [[ax, az], [bx, bz], [cx, cz]], up: ny > 0 });
    } else if (flat <= STEEP) {
      walls.push({ y0: Math.min(ay, by, cy), y1: Math.max(ay, by, cy), minX: Math.min(ax, bx, cx), maxX: Math.max(ax, bx, cx), minZ: Math.min(az, bz, cz), maxZ: Math.max(az, bz, cz), area: len / 2 });
    }
  }

  // Floors: flat up-facing surfaces with walls standing on them.
  const standing = (s: Surface): number => walls.reduce((sum, w) =>
    sum + (w.y0 <= s.y + 0.4 && w.y1 >= s.y + 1.6 && w.maxX >= s.box.minX - 0.5 && w.minX <= s.box.maxX + 0.5 && w.maxZ >= s.box.minZ - 0.5 && w.minZ <= s.box.maxZ + 0.5 ? w.area : 0), 0);
  let floors = surfaces(ups).filter((s) => standing(s) >= MIN_WALL_AREA).sort((a, b) => a.y - b.y);
  // Two floors closer than a storey (a raised platform, a landing): keep the larger one.
  const kept: Surface[] = [];
  for (const f of floors) {
    const prev = kept[kept.length - 1];
    if (prev && f.y - prev.y < MIN_LEVEL_HEIGHT) { if (areaOf(f) > areaOf(prev)) kept[kept.length - 1] = f; } else kept.push(f);
  }
  floors = kept;
  if (!floors.length) return { levels: [], warnings: [{ code: 'building.noFloors' }] };

  // Ceilings: flat down-facing surfaces. The highest one between two floors is the underside of the slab above.
  const ceilings = surfaces(downs);
  const levels: BuildingLevel[] = [];
  let holes = 0, lastSlab = 0.2;
  floors.forEach((floor, i) => {
    const next = floors[i + 1];
    const limit = next ? next.y - 0.005 : Infinity;
    const ceil = ceilings.filter((c) => c.y > floor.y + 1.5 && c.y <= limit).sort((a, b) => b.y - a.y)[0];
    let slab = lastSlab, height: number;
    if (next) {
      height = next.y - floor.y;
      if (ceil) slab = Math.min(0.6, Math.max(0.05, next.y - ceil.y));
    } else {
      const top = ceil ? ceil.y : Math.max(floor.y + 2.4, ...walls.filter((w) => w.y0 <= floor.y + 0.4 && w.maxX >= floor.box.minX - 0.5 && w.minX <= floor.box.maxX + 0.5 && w.maxZ >= floor.box.minZ - 0.5 && w.minZ <= floor.box.maxZ + 0.5).map((w) => w.y1));
      height = top - floor.y + slab;
    }
    lastSlab = slab;
    holes += floor.polys.reduce((n, p) => n + p.holes.length, 0);
    levels.push({ floorY: floor.y, height: Math.min(30, Math.max(1, Math.round(height * 1000) / 1000)), slab: Math.round(slab * 1000) / 1000, rooms: floor.polys.map((p) => p.outer) });
  });
  if (holes) warnings.push({ code: 'building.holesDropped', params: { count: holes } });
  const thickness = levels.map((l) => wallThicknessOf(l.rooms)).find((v) => v !== undefined);
  return { levels, ...(thickness !== undefined ? { wallThickness: thickness } : {}), warnings };
}

export interface BuildingImportResult { levels: number; rooms: number; skipped: number; issues: Issue[]; firstLevel: Id | null }

/**
 * Writes the analysis into the plan. An empty plan (no rooms yet) is replaced; otherwise the levels are added on top.
 * Rooms that fail the usual room checks are skipped and counted; the rest are kept.
 */
export function importBuilding(plan: Plan, analysis: BuildingAnalysis): BuildingImportResult {
  const result: BuildingImportResult = { levels: 0, rooms: 0, skipped: 0, issues: [], firstLevel: null };
  if (!analysis.levels.length) return result;
  const empty = plan.levels.every((l) => l.rooms.length === 0 && l.props.length === 0 && l.openings.length === 0 && l.stairs.length === 0);
  if (!empty && plan.levels.length + analysis.levels.length > 30) { result.issues.push({ code: 'level.invalid', severity: 'error', message: 'A building can have at most 30 levels.' }); return result; }
  const base = empty ? 0 : plan.levels.length;
  const keepId = empty ? plan.levels[0]?.id : undefined; // the first new level keeps the old id, so the editor's current level stays valid (also after undo)
  if (empty) { plan.levels = []; plan.vertices = {}; if (analysis.wallThickness && analysis.wallThickness >= 0.05 && analysis.wallThickness <= 1) plan.wallThickness = analysis.wallThickness; }
  const index = new VertexIndex(plan.vertices);
  analysis.levels.forEach((bl, i) => {
    const n = base + i + 1;
    const id = i === 0 && keepId ? keepId : nextId('L', plan.levels.map((l) => l.id));
    const level: Level = {
      id, name: n === 1 ? { en: 'Ground', ar: 'الأرضي' } : { en: `Level ${n}`, ar: `الدور ${n}` },
      height: bl.height, slab: bl.slab, rooms: [], openings: [], stairs: [], props: [],
    };
    plan.levels.push(level);
    result.levels++;
    result.firstLevel ??= id;
    for (const ring of bl.rooms) {
      const made = createRoom(plan, index, id, { points: ring, height: defaultRoomHeight(level) });
      if (made.ok) { result.rooms++; result.issues.push(...made.warnings); } else { result.skipped++; result.issues.push(...made.issues); }
    }
  });
  return result;
}
