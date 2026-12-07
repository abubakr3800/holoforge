import { describe, expect, it } from 'vitest';
import { createEmptyPlan } from '../src/plan';
import { VertexIndex } from '../src/graph';
import { createRoomFromSize } from '../src/rooms';
import { addOpening } from '../src/openings';
import { DEFAULT_PLAYER, OPEN_ANGLE, buildWorld, nearestLeaf, startState, stepPlayer, type PlayerState, type World } from '../src/walk';

const cfg = DEFAULT_PLAYER;
const none = { forward: 0, right: 0, run: false, jump: false };
const room = (w = 6, d = 4, extra = {}) => { const plan = createEmptyPlan(); createRoomFromSize(plan, new VertexIndex(plan.vertices), 'L0', w, d, [0, 0], extra); return plan; };
/** Runs `seconds` of simulation at `fps`, calling `each` after every frame. */
function run(world: World, s: PlayerState, input: Partial<typeof none>, seconds: number, fps: number, angles: Record<string, number> = {}, each?: (s: PlayerState) => void): PlayerState {
  const dt = 1 / fps;
  for (let t = 0; t < seconds; t += dt) { s = stepPlayer(world, angles, cfg, s, { ...none, ...input }, dt); each?.(s); }
  return s;
}

describe('walls are solid at every frame rate', () => {
  const world = buildWorld(room(), room().levels[0]);
  it.each([15, 30, 60, 72, 90, 144])('running into the right wall at %i fps stops at the wall minus the body radius', (fps) => {
    let maxX = 0;
    // yaw PI/2 looks along +x
    const end = run(world, startState(3, 2, Math.PI / 2), { forward: 1, run: true }, 4, fps, {}, (s) => { maxX = Math.max(maxX, s.x); });
    expect(maxX).toBeLessThanOrEqual(6 - cfg.radius + 1e-6);
    expect(end.x).toBeCloseTo(6 - cfg.radius, 3);
  });
  it('a diagonal run into a corner never leaves the room', () => {
    let out = false;
    run(world, startState(3, 2, Math.PI / 4), { forward: 1, run: true }, 6, 60, {}, (s) => { if (s.x < cfg.radius - 1e-6 || s.x > 6 - cfg.radius + 1e-6 || s.z < cfg.radius - 1e-6 || s.z > 4 - cfg.radius + 1e-6) out = true; });
    expect(out).toBe(false);
  });
  it('the player slides along a wall instead of sticking', () => {
    const end = run(world, startState(3, 2, Math.PI / 4), { forward: 1 }, 3, 60); // runs into the +x wall at 45 degrees and keeps moving in z
    expect(end.z).toBeGreaterThan(3);
  });
});

describe('jumping and gravity', () => {
  const world = buildWorld(room(6, 4, { height: 6 }), room(6, 4, { height: 6 }).levels[0]);
  it('apex = v² / 2g within 1 cm, whatever the frame rate', () => {
    for (const fps of [30, 60, 144]) {
      let apex = 0;
      run(world, startState(3, 2), { jump: true }, 1.2, fps, {}, (s) => { apex = Math.max(apex, s.y); });
      expect(Math.abs(apex - cfg.jumpSpeed ** 2 / (2 * cfg.gravity))).toBeLessThan(0.01);
    }
  });
  it('lands back on the floor and can jump again', () => {
    let s = stepPlayer(world, {}, cfg, startState(3, 2), { ...none, jump: true }, 1 / 60); // one press of the jump key
    expect(s.y).toBeGreaterThan(0);
    s = run(world, s, {}, 2, 60);
    expect(s.y).toBe(0); expect(s.onGround).toBe(true);
    s = stepPlayer(world, {}, cfg, s, { ...none, jump: true }, 1 / 60);
    expect(s.y).toBeGreaterThan(0); // and again
  });
  it('cannot jump while in the air (no double jump)', () => {
    let apex = 0;
    run(world, startState(3, 2), { jump: true }, 0.6, 60, {}, (s) => { apex = Math.max(apex, s.y); });
    expect(apex).toBeLessThan(0.82);
  });
  it('the head stops at a low ceiling', () => {
    const low = buildWorld(room(6, 4, { height: 2.5 }), room(6, 4, { height: 2.5 }).levels[0]);
    let top = 0;
    run(low, startState(3, 2), { jump: true }, 1.2, 60, {}, (s) => { top = Math.max(top, s.y + cfg.height); });
    expect(top).toBeLessThanOrEqual(2.5 + 1e-9);
  });
});

describe('doors', () => {
  const setup = (patch = {}) => {
    const plan = room();
    addOpening(plan, 'r1', 1, { type: 'door', ...patch }); // right wall (x = 6), 4 m long, centred: z 1.55..2.45
    return buildWorld(plan, plan.levels[0]);
  };
  const walkOut = (world: World, angle: number, fps = 60) => run(world, startState(4.5, 2, Math.PI / 2), { forward: 1 }, 4, fps, { o1: angle });
  it('a closed door blocks the doorway (the leaf stands in the middle of the 0.2 m wall, so the player stops 0.1 m deeper than at the wall)', () => {
    expect(walkOut(setup(), 0).x).toBeLessThan(5.8);
  });
  it('an open door lets the player through (0.9 m wide, 0.56 m body)', () => {
    expect(walkOut(setup(), OPEN_ANGLE).x).toBeGreaterThan(6.5);
  });
  it('the leaf itself is solid when half open', () => {
    const world = setup();
    const leaf = world.leaves[0];
    expect(leaf.id).toBe('o1');
    expect(nearestLeaf(world, startState(5.5, 2), { o1: 0 })?.id).toBe('o1');
    expect(nearestLeaf(world, startState(1, 1), { o1: 0 })).toBeNull();
  });
  it('a door that swings into the room, hinged at the second corner, opens the other way', () => {
    const world = setup({ hinge: 'end', swing: 'out' });
    expect(walkOut(world, OPEN_ANGLE).x).toBeGreaterThan(6.5);
  });
  it('the head cannot pass above the opening: the wall above a door is solid', () => {
    const world = setup();
    let maxX = 0;
    run(world, startState(4.5, 2, Math.PI / 2), { forward: 1, jump: true }, 4, 60, { o1: 0 }, (s) => { maxX = Math.max(maxX, s.x); });
    expect(maxX).toBeLessThan(5.8);
  });
});

describe('windows', () => {
  const through = (sill: number) => {
    const plan = room();
    addOpening(plan, 'r1', 1, { type: 'window', sill, width: 1.2, height: 2.4 });
    const world = buildWorld(plan, plan.levels[0]);
    world.glass.length = 0; // an open window frame: no glass, to test only the sill
    let maxX = 0;
    run(world, startState(4.5, 2, Math.PI / 2), { forward: 1, run: true, jump: true }, 3, 60, {}, (s) => { maxX = Math.max(maxX, s.x); });
    return maxX;
  };
  it('a low sill (0.4 m) can be vaulted with a running jump; a high sill (0.9 m) cannot (the jump is only 0.82 m)', () => {
    expect(through(0.4)).toBeGreaterThan(6.4);
    expect(through(0.9)).toBeLessThan(6 - cfg.radius + 0.01);
  });
  it('glass is solid', () => {
    const plan = room();
    addOpening(plan, 'r1', 1, { type: 'window', sill: 0.3, width: 1.2, height: 2.4 });
    const world = buildWorld(plan, plan.levels[0]);
    let maxX = 0;
    run(world, startState(4.5, 2, Math.PI / 2), { forward: 1, run: true, jump: true }, 3, 60, {}, (s) => { maxX = Math.max(maxX, s.x); });
    expect(maxX).toBeLessThan(6 - 0.1);
  });
});

describe('directions', () => {
  const world = buildWorld(room(20, 20), room(20, 20).levels[0]);
  it('forward goes the way the player faces; the right key moves to the right-hand side', () => {
    const f = run(world, startState(10, 10, 0), { forward: 1 }, 1, 60);
    expect(f.z).toBeGreaterThan(11); expect(Math.abs(f.x - 10)).toBeLessThan(1e-6);
    const r = run(world, startState(10, 10, 0), { right: 1 }, 1, 60); // facing +z, right-hand side is -x
    expect(r.x).toBeLessThan(9); expect(Math.abs(r.z - 10)).toBeLessThan(1e-6);
    const e = run(world, startState(10, 10, Math.PI / 2), { forward: 1 }, 1, 60); // yaw PI/2 faces +x
    expect(e.x).toBeGreaterThan(11);
  });
  it('walking diagonally is not faster than walking straight', () => {
    const d = run(world, startState(10, 10, 0), { forward: 1, right: 1 }, 1, 60);
    expect(Math.hypot(d.x - 10, d.z - 10)).toBeLessThan(DEFAULT_PLAYER.walkSpeed + 0.01);
  });
});
