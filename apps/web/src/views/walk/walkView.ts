/**
 * First-person walk mode. The physics lives in the kernel (walk.ts: gravity, jumping, solid walls, windows and doors);
 * this file only turns keys and the mouse into input, runs the clock, animates door leaves and draws what the player sees.
 *
 * Controls: click the view to capture the mouse, W A S D / arrows move, Shift runs, Space jumps, E opens or closes the nearest door,
 * Esc gives the mouse back. Time is capped at 100 ms per frame, and the kernel splits it into 1/240 s steps.
 */
import * as THREE from 'three';
import { OPEN_ANGLE, buildWorld, centroid, findLevel, interiorPoint, leafDirection, nearestLeaf, playerConfig, pointInPolygon, roomRing, startState, stepPlayer, type DoorLeaf, type Id, type PlayerState, type World } from '@holoforge/plan-kernel';
import type { Store } from '../../state/store';
import { t } from '../../i18n';
import { h } from '../../ui/dom';
import { buildLevelGroup, disposeObject, paletteFromCss } from '../view3d/sceneBuilder';
import { buildFixtures } from '../view3d/fixtureScene';
import { openStartPicker, type PickerHandle } from './startPicker';

const DOOR_SPEED = 3.2; // radians per second (a door opens in about half a second)
const RELIGHT = 2.5;    // metres walked before the nearest lights are chosen again (only some fixtures become real lights)
const LOOK = 0.0022;    // radians per pixel of mouse movement

let startOffered = false; // the start map opens by itself once per page load, so the choice is easy to find

export class WalkView {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.05, 500);
  private building: THREE.Group | null = null;
  private leafMeshes = new Map<Id, THREE.Mesh>();
  private world: World = { pieces: [], glass: [], leaves: [], rooms: [], floors: [], steps: [] };
  private angles: Record<Id, number> = {};
  private targets: Record<Id, number> = {};
  private player: PlayerState = startState(0, 0);
  private pitch = 0;
  private keys = new Set<string>();
  private raf = 0;
  private last = 0;
  private ro: ResizeObserver;
  private unsubscribe: () => void;
  private hud: HTMLElement;
  private prompt: HTMLElement;
  private hint: HTMLElement;
  private cleanup: (() => void)[] = [];
  private picker: PickerHandle | null = null;
  private lights: THREE.Group | null = null;
  private lightsAt: [number, number] = [0, 0];
  private lightsTime = 0;

  constructor(private host: HTMLElement, private store: Store, private hooks: { onFrame(ms: number, calls: number): void; onInfo(text: string): void }) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'plan-canvas';
    this.renderer.domElement.tabIndex = 0;
    host.append(this.renderer.domElement);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // shadows are drawn again when the lights change or a door moves, not every frame
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1.15));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(-6, 12, 8); this.scene.add(sun);

    this.prompt = h('div', { class: 'walk-prompt' });
    this.hint = h('div', { class: 'view3d-hint' }, t('builder.walk.hint'));
    this.hud = h('div', { class: 'walk-hud' }, h('div', { class: 'walk-cross' }), this.prompt,
      h('div', { class: 'walk-tools' },
        h('button', { class: 'btn', onclick: () => { this.spawn(); } }, t('builder.walk.respawn')),
        h('button', { class: 'btn btn--primary', onclick: () => this.chooseStart() }, t('builder.walk.chooseStart'))));
    host.append(this.hud, this.hint);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.bind();
    this.unsubscribe = store.subscribe((_s, c) => { if (c.has('plan') || c.has('theme') || c.has('levelId')) this.rebuild(); });
    this.rebuild();
    this.spawn();
    if (!startOffered && !store.state.plan.start && (findLevel(store.state.plan, store.state.levelId)?.rooms.length ?? 0) > 0) { startOffered = true; this.chooseStart(); }
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf); this.picker?.close(); this.unsubscribe(); this.ro.disconnect(); this.cleanup.forEach((f) => f());
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    if (this.building) disposeObject(this.building);
    this.renderer.dispose(); this.renderer.domElement.remove(); this.hud.remove(); this.hint.remove();
  }

  /** Puts the player at the saved start of this level (`plan.start`: a spot and a direction), else in the middle of the first room, facing +z. */
  private spawn(): void {
    const { plan, levelId } = this.store.state;
    const level = findLevel(plan, levelId);
    const start = plan.start?.level === levelId ? plan.start : undefined;
    const room = (start && level?.rooms.find((r) => r.id === start.room)) || level?.rooms[0];
    const ring = room && roomRing(plan, room);
    const own = start && room?.id === start.room ? start : undefined; // a saved spot only counts for its own room
    const [x, z] = own?.at && ring && pointInPolygon(own.at, ring) ? own.at : ring ? (own ? interiorPoint(ring) : centroid(ring)) : [0, 0];
    this.player = startState(x, z, own?.yaw ?? 0); this.pitch = 0;
    this.angles = {}; this.targets = {};
  }

  /** Opens the map where the start is chosen; the mouse is released and the walk pauses its keys until it closes. */
  private chooseStart(): void {
    if (this.picker || !findLevel(this.store.state.plan, this.store.state.levelId)?.rooms.length) return;
    this.keys.clear();
    this.picker = openStartPicker(this.host, this.store, () => { this.picker = null; this.spawn(); this.renderer.domElement.focus(); });
  }

  private resize(): void {
    const w = Math.max(this.host.clientWidth, 1), hh = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(w, hh); this.camera.aspect = w / hh; this.camera.updateProjectionMatrix();
  }

  /** Rebuilds the scene and the collision world from the plan. Door angles of doors that still exist are kept. */
  private rebuild(): void {
    const { plan, levelId } = this.store.state;
    const level = findLevel(plan, levelId);
    this.scene.background = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--plan-bg').trim());
    if (this.building) { this.scene.remove(this.building); disposeObject(this.building); this.building = null; }
    this.leafMeshes.clear();
    if (!level) return;
    this.building = buildLevelGroup(plan, level, paletteFromCss(), ['door'], () => this.rebuild()); // doors are drawn separately, because they move
    this.world = buildWorld(plan, level);
    const doorColor = paletteFromCss().door;
    for (const leaf of this.world.leaves) {
      const geo = new THREE.BoxGeometry(leaf.width, leaf.height, leaf.thickness).translate(leaf.width / 2, leaf.height / 2, 0);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: doorColor, roughness: 0.8 }));
      mesh.position.set(leaf.hinge[0], leaf.y0, leaf.hinge[1]);
      this.building.add(mesh); this.leafMeshes.set(leaf.id, mesh);
      this.angles[leaf.id] ??= 0; this.targets[leaf.id] ??= this.angles[leaf.id] > 0 ? OPEN_ANGLE : 0;
      this.poseLeaf(leaf);
    }
    this.lights = null;
    this.relight();
    this.scene.add(this.building);
  }

  /** The fixtures of this level: their bodies and the nearest real lights (with shadows), chosen around where the player stands. */
  private relight(): void {
    const { plan, levelId } = this.store.state, level = findLevel(plan, levelId);
    if (!this.building || !level) return;
    if (this.lights) { this.building.remove(this.lights); disposeObject(this.lights); }
    const eye = new THREE.Vector3(this.player.x, this.player.y + 1.5, this.player.z);
    this.lights = buildFixtures(plan, level, [], eye, () => this.rebuild());
    this.building.add(this.lights);
    this.building.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.noShadow) return;
      m.receiveShadow = true;
      m.castShadow = !(Array.isArray(m.material) ? m.material : [m.material]).some((x) => x.transparent);
    });
    this.lightsAt = [this.player.x, this.player.z]; this.lightsTime = performance.now();
    this.renderer.shadowMap.needsUpdate = true;
  }

  private poseLeaf(leaf: DoorLeaf): void {
    const d = leafDirection(leaf, this.angles[leaf.id] ?? 0);
    const mesh = this.leafMeshes.get(leaf.id);
    if (mesh) mesh.rotation.y = Math.atan2(-d[1], d[0]); // rotating +x by a about y gives (cos a, 0, -sin a)
  }

  // ---- input ---------------------------------------------------------------------------------

  private bind(): void {
    const el = this.renderer.domElement;
    const on = <T extends keyof WindowEventMap>(type: T, fn: (e: WindowEventMap[T]) => void) => { window.addEventListener(type, fn as EventListener); this.cleanup.push(() => window.removeEventListener(type, fn as EventListener)); };
    const onEl = (type: string, fn: (e: Event) => void) => { el.addEventListener(type, fn); this.cleanup.push(() => el.removeEventListener(type, fn)); };
    onEl('click', () => { if (document.pointerLockElement !== el) el.requestPointerLock?.(); el.focus(); });
    on('mousemove', (e) => {
      if (document.pointerLockElement !== el) return;
      this.player.yaw -= e.movementX * LOOK; // turning right lowers yaw
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * LOOK));
    });
    on('keydown', (e) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select') || e.ctrlKey || e.metaKey) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'KeyE' && !e.repeat) this.useDoor();
      this.keys.add(e.code);
    });
    on('keyup', (e) => { this.keys.delete(e.code); });
    on('blur', () => this.keys.clear());
  }

  private useDoor(): void {
    const leaf = nearestLeaf(this.world, this.player, this.angles);
    if (!leaf || leaf.locked) return;
    this.targets[leaf.id] = (this.targets[leaf.id] ?? 0) > 0 ? 0 : OPEN_ANGLE;
  }

  // ---- frame loop ----------------------------------------------------------------------------

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const t0 = performance.now();
    const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    const cfg = playerConfig(this.store.state.plan);
    this.player = stepPlayer(this.world, this.angles, cfg, this.player,
      { forward: k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), right: k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), run: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'), jump: this.keys.has('Space') }, dt);
    for (const leaf of this.world.leaves) {
      const cur = this.angles[leaf.id] ?? 0, goal = this.targets[leaf.id] ?? 0;
      if (cur !== goal) { this.renderer.shadowMap.needsUpdate = true; this.angles[leaf.id] = cur < goal ? Math.min(goal, cur + DOOR_SPEED * dt) : Math.max(goal, cur - DOOR_SPEED * dt); this.poseLeaf(leaf); }
    }
    const p = this.player;
    if (Math.hypot(p.x - this.lightsAt[0], p.z - this.lightsAt[1]) > RELIGHT && now - this.lightsTime > 500) this.relight();
    this.camera.position.set(p.x, p.y + cfg.eye, p.z);
    this.camera.rotation.set(this.pitch, p.yaw + Math.PI, 0, 'YXZ');
    this.renderer.render(this.scene, this.camera);
    const near = nearestLeaf(this.world, p, this.angles);
    this.prompt.textContent = near ? (near.locked ? t('builder.walk.locked') : t((this.targets[near.id] ?? 0) > 0 ? 'builder.walk.closeDoor' : 'builder.walk.openDoor')) : '';
    this.hooks.onInfo(t('builder.walk.position', { x: p.x.toFixed(2), y: p.y.toFixed(2), z: p.z.toFixed(2) }));
    this.hooks.onFrame(performance.now() - t0, this.renderer.info.render.calls);
  };
}
