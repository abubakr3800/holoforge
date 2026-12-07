/**
 * Walking through the environment (milestone E7): a first-person character with gravity, jumping and solid walls,
 * windows and doors. Pure maths (no three.js, no clock): the web view feeds it input and a time step.
 *
 * Model: the player is a vertical capsule seen from above as a circle (`radius`) with a height. Every wall face is a
 * vertical rectangle (a segment on the plan plus a height range); a face blocks the player only while the player's
 * body overlaps its height range, so a low window sill can be vaulted but a full wall cannot. Doors are solid leaves
 * that swing: closed they block, open they leave the doorway free. Time is cut into 1/240 s sub-steps inside
 * `stepPlayer`, so the player cannot pass through a wall at any frame rate (tested at 15 to 144 fps).
 *
 * Levels and stairs: `buildBuildingWorld` puts every level in one world at its real height. The player stands on the highest
 * support at or below its feet (+ `stepUp`): the ground, the floor of an upper room (minus stairwell openings) or the top of a stair step.
 * A step whose top is more than `stepUp` above the feet is a wall; a lower one is climbed with a smooth rise, so walking up a stair
 * feels like climbing, not teleporting. Falling off an edge (or through a stairwell) is real: gravity takes over.
 *
 * Not yet: standing on sills or props.
 */
import type { Id, Level, Plan, Vec2 } from './model';
import { edgeFrame } from './openings';
import { openingDepths, wallPieces, type WallPiece } from './mesh';
import { pointInPolygon } from './geometry/polygon';
import { roomRing } from './plan';
import { bbox, centroid } from './geometry/polygon';
import { levelElevation } from './levels';
import { buildStair, stairHoles } from './stairs';

export interface PlayerConfig {
  /** Body radius seen from above, metres. */
  radius: number; height: number; eye: number;
  walkSpeed: number; runSpeed: number; jumpSpeed: number; gravity: number; accel: number;
  /** The highest edge (a stair riser, a threshold) the player walks up without jumping, metres. */
  stepUp: number;
}
export const DEFAULT_PLAYER: PlayerConfig = { radius: 0.28, height: 1.75, eye: 1.65, walkSpeed: 1.6, runSpeed: 3.2, jumpSpeed: 4.0, gravity: 9.81, accel: 25, stepUp: 0.4 };
export const playerConfig = (plan: Plan): PlayerConfig => ({ ...DEFAULT_PLAYER, ...plan.player });

export interface PlayerState { x: number; y: number; z: number; vx: number; vy: number; vz: number; onGround: boolean; yaw: number }
export interface WalkInput { forward: number; right: number; run: boolean; jump: boolean }

/** A door leaf that can swing. `closed` is the unit direction from the hinge when shut; it turns toward `swing` as it opens. */
export interface DoorLeaf { id: Id; hinge: Vec2; closed: Vec2; swing: Vec2; width: number; height: number; y0: number; thickness: number; locked: boolean }
export interface GlassPane { a: Vec2; b: Vec2; y0: number; y1: number }
/** The floor of a room on an upper level: you can stand on it except inside `holes` (stairwells). `box` is a quick reject. */
export interface Support { ring: Vec2[]; holes: Vec2[][]; y: number; box: BBox }
/** One stair step: a solid block whose top is at `top` (absolute). */
export interface StepBlock { poly: Vec2[]; top: number; box: BBox }
/** A room as the ceiling sees it: `ceil` is the absolute height of the ceiling, `holes` are stairwell openings in it. */
export interface CeilingRoom { ring: Vec2[]; ceil: number; holes: Vec2[][] }
export interface World { pieces: WallPiece[]; glass: GlassPane[]; leaves: DoorLeaf[]; rooms: CeilingRoom[]; floors: Support[]; steps: StepBlock[] }
type BBox = { minX: number; minZ: number; maxX: number; maxZ: number };

/** One level as a world at height `y0` (0 for a lone level). Doors, windows and walls are shifted up by `y0`. */
function levelWorld(plan: Plan, level: Level, y0: number, ceilHoles: Vec2[][]): World {
  const depths = openingDepths(plan, level);
  const glass: GlassPane[] = [], leaves: DoorLeaf[] = [];
  for (const o of level.openings) {
    const f = edgeFrame((id) => plan.vertices[id], o.edge);
    if (!f) continue;
    const mid = (depths.get(o.id) ?? plan.wallThickness) / 2;
    const P = (u: number): Vec2 => [f.a[0] + f.dir[0] * u + f.out[0] * mid, f.a[1] + f.dir[1] * u + f.out[1] * mid];
    if (o.type === 'window') { glass.push({ a: P(o.offset), b: P(o.offset + o.width), y0: y0 + o.sill, y1: y0 + o.sill + o.height }); continue; }
    const along = o.hinge === 'start' ? 1 : -1, into = o.swing === 'in' ? -1 : 1;
    leaves.push({
      id: o.id, hinge: P(o.hinge === 'start' ? o.offset : o.offset + o.width),
      closed: [f.dir[0] * along, f.dir[1] * along], swing: [f.out[0] * into, f.out[1] * into],
      width: o.width - 0.01, height: o.height - 0.005, y0: y0 + o.sill + 0.01, thickness: o.leafThickness, locked: o.locked,
    });
  }
  const rooms = level.rooms.flatMap((r) => { const ring = roomRing(plan, r); return ring ? [{ ring, ceil: y0 + r.height, holes: ceilHoles }] : []; });
  const pieces = wallPieces(plan, level).map((p) => (y0 === 0 ? p : { ...p, y0: p.y0 + y0, y1: p.y1 + y0 }));
  return { pieces, glass, leaves, rooms, floors: [], steps: [] };
}

/** A single level on its own (floor at height 0), the way the first versions walked. */
export function buildWorld(plan: Plan, level: Level): World { return levelWorld(plan, level, 0, []); }

/**
 * The whole building: every level at its real height, the floors of the upper levels as supports (with the stairwell openings cut out),
 * the lower rooms' ceilings with the same openings, and every stair step as a block. This is what walking uses.
 */
export function buildBuildingWorld(plan: Plan): World {
  const world: World = { pieces: [], glass: [], leaves: [], rooms: [], floors: [], steps: [] };
  plan.levels.forEach((level, index) => {
    const y0 = levelElevation(plan, level.id);
    const w = levelWorld(plan, level, y0, stairHoles(plan, level.id, 'ceiling'));
    world.pieces.push(...w.pieces); world.glass.push(...w.glass); world.leaves.push(...w.leaves); world.rooms.push(...w.rooms);
    if (index > 0) {
      const holes = stairHoles(plan, level.id, 'floor');
      for (const r of level.rooms) { const ring = roomRing(plan, r); if (ring) world.floors.push({ ring, holes, y: y0, box: bbox(ring) }); }
    }
    for (const stair of level.stairs) {
      const m = buildStair(plan, stair);
      if (m) for (const b of m.boxes) world.steps.push({ poly: b.poly, top: b.top, box: bbox(b.poly) });
    }
  });
  return world;
}

/** Direction of a leaf from its hinge when opened by `angle` radians (0 = closed, PI/2 = square to the wall). */
export const leafDirection = (leaf: DoorLeaf, angle: number): Vec2 =>
  [leaf.closed[0] * Math.cos(angle) + leaf.swing[0] * Math.sin(angle), leaf.closed[1] * Math.cos(angle) + leaf.swing[1] * Math.sin(angle)];

export function leafSegment(leaf: DoorLeaf, angle: number): [Vec2, Vec2] {
  const d = leafDirection(leaf, angle);
  return [leaf.hinge, [leaf.hinge[0] + d[0] * leaf.width, leaf.hinge[1] + d[1] * leaf.width]];
}

export const OPEN_ANGLE = Math.PI / 2;

/** The nearest door within `reach` metres of the player, or null. */
export function nearestLeaf(world: World, s: PlayerState, angles: Readonly<Record<Id, number>>, reach = 1.6): DoorLeaf | null {
  let best: DoorLeaf | null = null, bestD = reach;
  for (const leaf of world.leaves) {
    const [a, b] = leafSegment(leaf, angles[leaf.id] ?? 0);
    const d = distToSegment(s.x, s.z, a, b);
    if (d < bestD) { bestD = d; best = leaf; }
  }
  return best;
}

const distToSegment = (px: number, pz: number, a: Vec2, b: Vec2): number => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
};

/** Pushes a circle out of a segment. Returns the corrected centre, or null if they do not touch. */
function pushOut(px: number, pz: number, r: number, a: Vec2, b: Vec2): Vec2 | null {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  const cx = a[0] + dx * t, cz = a[1] + dz * t, ox = px - cx, oz = pz - cz, d = Math.hypot(ox, oz);
  if (d >= r) return null;
  if (d > 1e-9) return [cx + (ox / d) * r, cz + (oz / d) * r];
  const len = Math.sqrt(l2) || 1;
  return [cx + (-dz / len) * r, cz + (dx / len) * r];
}

const SUBSTEP = 1 / 240;
const EPS = 1e-3;

/** Absolute height of the lowest ceiling above the feet (at `y`) at a point, or no limit outside. Stairwell openings let you through. */
export function ceilingAt(world: World, x: number, z: number, y = 0): number {
  let h = Infinity;
  for (const r of world.rooms) {
    if (r.ceil <= y + 0.2 || r.ceil >= h) continue;
    if (pointInPolygon([x, z], r.ring) && !r.holes.some((hole) => pointInPolygon([x, z], hole))) h = r.ceil;
  }
  return h;
}

const inBox = (b: BBox, x: number, z: number, pad = 0): boolean => x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad;

/** The highest thing to stand on at (x, z) that is at most `reach` above the feet at `y`: the ground (0), an upper floor or a step top. */
export function groundAt(world: World, x: number, z: number, y: number, reach: number): number {
  const limit = y + reach + 1e-6;
  let g = 0;
  for (const f of world.floors) if (f.y > g && f.y <= limit && inBox(f.box, x, z) && pointInPolygon([x, z], f.ring) && !f.holes.some((hole) => pointInPolygon([x, z], hole))) g = f.y;
  for (const s of world.steps) if (s.top > g && s.top <= limit && inBox(s.box, x, z) && pointInPolygon([x, z], s.poly)) g = s.top;
  return g;
}

const CLIMB = 4.0;     // metres per second the body rises while stepping up (a riser is climbed in under a tenth of a second)
const DROP = 6.0;      // metres per second the body follows the ground down a stair
const STEP_DOWN = 0.45; // a drop up to this is walked down; more is a fall

/**
 * Advances the player by `dt` seconds. `angles` is each door's current opening angle (0 closed .. PI/2 open);
 * the web layer animates it. Returns a new state; the input is not changed.
 */
export function stepPlayer(world: World, angles: Readonly<Record<Id, number>>, cfg: PlayerConfig, s0: PlayerState, input: WalkInput, dt: number): PlayerState {
  let s = { ...s0 };
  const n = Math.max(1, Math.ceil(dt / SUBSTEP)), h = dt / n;
  for (let i = 0; i < n; i++) s = substep(world, angles, cfg, s, input, h);
  return s;
}

function substep(world: World, angles: Readonly<Record<Id, number>>, cfg: PlayerConfig, s: PlayerState, input: WalkInput, h: number): PlayerState {
  // wanted horizontal velocity from the input, relative to where the player looks (yaw 0 looks along +z; turning right lowers yaw)
  const speed = input.run ? cfg.runSpeed : cfg.walkSpeed;
  const f = Math.max(-1, Math.min(1, input.forward)), r = Math.max(-1, Math.min(1, input.right));
  const len = Math.hypot(f, r) || 1, k = Math.min(1, len) / len;
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  // facing (sin yaw, cos yaw), the right-hand side in a y-up right-handed world is (-cos yaw, sin yaw)
  const wx = (sin * f - cos * r) * k * speed, wz = (cos * f + sin * r) * k * speed;
  // on the ground the player follows the wanted velocity quickly; in the air it keeps its momentum with a little steering
  const a = (s.onGround ? cfg.accel : cfg.accel * 0.15) * h;
  const dvx = wx - s.vx, dvz = wz - s.vz, dv = Math.hypot(dvx, dvz);
  const kk = dv <= a ? 1 : a / dv;
  const vx = s.vx + dvx * kk, vz = s.vz + dvz * kk;

  let vy = s.vy, y = s.y, onGround = s.onGround;
  if (onGround && input.jump) { vy = cfg.jumpSpeed; onGround = false; }
  if (!onGround) {
    y += vy * h - 0.5 * cfg.gravity * h * h; // exact for constant gravity, so the jump apex does not depend on the step size
    vy -= cfg.gravity * h;
  }
  const x0 = s.x + vx * h, z0 = s.z + vz * h;
  let x = x0, z = z0;

  // head against the ceiling
  const ceil = ceilingAt(world, x, z, y);
  if (y + cfg.height > ceil) { y = ceil - cfg.height; if (vy > 0) vy = 0; }

  // push out of every wall face, window and door leaf that the body overlaps in height
  const head = y + cfg.height;
  const blockers: { a: Vec2; b: Vec2; pad: number }[] = [];
  for (const p of world.pieces) if (head > p.y0 + EPS && y < p.y1 - EPS) blockers.push({ a: p.a, b: p.b, pad: 0 });
  for (const g of world.glass) if (head > g.y0 + EPS && y < g.y1 - EPS) blockers.push({ a: g.a, b: g.b, pad: 0 });
  for (const leaf of world.leaves) {
    if (head > leaf.y0 + EPS && y < leaf.y0 + leaf.height - EPS) { const [a, b] = leafSegment(leaf, angles[leaf.id] ?? 0); blockers.push({ a, b, pad: leaf.thickness / 2 }); }
  }
  // a stair step taller than the body can step up is a wall; lower ones are climbed (the ground below follows them)
  for (const st of world.steps) {
    if (st.top <= y + cfg.stepUp + EPS || !inBox(st.box, x, z, cfg.radius)) continue;
    for (let i = 0; i < st.poly.length; i++) blockers.push({ a: st.poly[i], b: st.poly[(i + 1) % st.poly.length], pad: 0 });
  }
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const k2 of blockers) {
      const fixed = pushOut(x, z, cfg.radius + k2.pad, k2.a, k2.b);
      if (fixed) { x = fixed[0]; z = fixed[1]; moved = true; }
    }
    if (!moved) break;
  }
  // drop the velocity that pointed into a wall, so the player slides along it instead of sticking
  let vxo = vx, vzo = vz;
  const cx = x - x0, cz = z - z0, cl = Math.hypot(cx, cz);
  if (cl > 1e-9) {
    const nx = cx / cl, nz = cz / cl, into = vxo * nx + vzo * nz;
    if (into < 0) { vxo -= into * nx; vzo -= into * nz; }
  }
  // standing: follow the ground up (stairs) or down; walking off an edge starts a fall; falling lands on whatever is at the feet
  if (onGround) {
    const g = groundAt(world, x, z, y, cfg.stepUp);
    if (g > y) y = Math.min(g, y + CLIMB * h);
    else if (y - g <= STEP_DOWN) y = Math.max(g, y - DROP * h);
    else { onGround = false; if (vy > 0) vy = 0; }
  } else {
    const g = groundAt(world, x, z, y, 0.02);
    if (y <= g + 1e-9 && vy <= 0) { y = g; vy = 0; onGround = true; }
  }
  return { x, y, z, vx: vxo, vy, vz: vzo, onGround, yaw: s.yaw };
}

export const startState = (x: number, z: number, yaw = 0, y = 0): PlayerState => ({ x, y, z, vx: 0, vy: 0, vz: 0, onGround: true, yaw });

/**
 * Where walking starts. Order of choice: the room you pass, else the plan's saved start (`plan.start`), else the first room of the first level.
 * The spot is the middle of the room (or, for an L- or U-shaped room whose centre is outside it, the point farthest from every wall);
 * `plan.start.at` / `.yaw` override the spot and the direction. Height is that level's real floor height.
 */
export function spawnState(plan: Plan, pick?: { levelId?: Id; roomId?: Id }): { state: PlayerState; levelId: Id; roomId: Id } | null {
  const want = pick?.roomId ? { level: pick.levelId, room: pick.roomId } : plan.start ? { level: plan.start.level, room: plan.start.room } : null;
  let level = want ? plan.levels.find((l) => l.rooms.some((r) => r.id === want.room)) : undefined;
  let room = level?.rooms.find((r) => r.id === want?.room);
  if (!room) { level = plan.levels.find((l) => l.rooms.length > 0); room = level?.rooms[0]; }
  if (!level || !room) return null;
  const ring = roomRing(plan, room);
  if (!ring) return null;
  const saved = !pick?.roomId && plan.start?.room === room.id ? plan.start : undefined;
  const [x, z] = saved?.at && pointInPolygon(saved.at, ring) ? saved.at : interiorPoint(ring);
  return { state: startState(x, z, saved?.yaw ?? 0, levelElevation(plan, level.id)), levelId: level.id, roomId: room.id };
}

/** A point inside the polygon, as far from the edges as a coarse search finds: the centre when it is inside, else the best grid point. */
export function interiorPoint(ring: readonly Vec2[]): Vec2 {
  const c = centroid(ring);
  if (pointInPolygon(c, ring)) return c;
  const b = bbox(ring);
  let best: Vec2 = ring[0], bestD = -1;
  const N = 24;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const p: Vec2 = [b.minX + ((b.maxX - b.minX) * i) / N, b.minZ + ((b.maxZ - b.minZ) * j) / N];
    if (!pointInPolygon(p, ring)) continue;
    let d = Infinity;
    for (let k = 0; k < ring.length; k++) d = Math.min(d, distToSegment(p[0], p[1], ring[k], ring[(k + 1) % ring.length]));
    if (d > bestD) { bestD = d; best = p; }
  }
  return best;
}
