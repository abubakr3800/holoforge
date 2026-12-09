/**
 * The 3D view: an orbit camera around the building. It rebuilds the level meshes when the plan changes
 * (in the main thread for now; Step 5+ moves this into a worker with dirty-room rebuilds) and renders on demand.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { F, bbox, findLevel, findRow, fixtureAim, fixtureSelectionId, fixtureY, levelElevation, panTiltFromAim, parseFixtureId, propFootprint, roomRing, updateFixtures, updateFixtureType, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../../state/store';
import { t } from '../../i18n';
import { runEdit } from '../../ui/actions';
import { h } from '../../ui/dom';
import { aimQuat, modelQuat } from '../../export/orient';
import { modelRoot } from './propsScene';
import { applyLod } from './lod';
import { buildFixtures } from './fixtureScene';
import { buildLevelGroup, disposeObject } from './sceneBuilder';

const SNAP = THREE.MathUtils.degToRad(15); // the rotation step of the gizmo when Snap is on
const SIZE_KEY = 'hf.gizmoSize';
const PICK_PX = 22;                        // how close (on screen) a click must be to a fixture to pick it

const css = (name: string) => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());

export interface View3DHooks { onFrame(ms: number, calls: number): void }

export class View3D {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
  private controls: OrbitControls;
  private building: THREE.Group | null = null;
  private selection = new THREE.Group();
  private floorGrid: THREE.GridHelper | null = null;
  private ceilings = false;
  private dirty = true;
  private raf = 0;
  private ro: ResizeObserver;
  private unsubscribe: () => void;
  private bar: HTMLElement;
  private hint: HTMLElement;
  // Rotation gizmo of the selected fixture. `proxy` stands where the fixture is, turned as it is aimed; the rings turn the proxy, and
  // the new pan and tilt are stored once, when the mouse is released (one undo step, and the lights are rebuilt once).
  private gizmo: TransformControls;
  private proxy = new THREE.Object3D();
  private aimLine: THREE.Line;
  private readout: HTMLElement;
  private lampId: number | null = null;
  private turning = false;
  private shift = false;
  private down: { x: number; y: number } | null = null;
  private cleanup: (() => void)[] = [];
  // "Model only" turns just the body of the fixture's type (its `modelRot`), with the light left where it is, to line a flipped or leaning model up with the light.
  private editModel = false;
  private modelMode = false; // editModel, and the selected fixture really has a model
  private ghost: THREE.Group | null = null;
  private lampTools: HTMLElement;
  private bothBtn: HTMLButtonElement;
  private modelBtn: HTMLButtonElement;

  constructor(private host: HTMLElement, private store: Store, private hooks: View3DHooks) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'plan-canvas';
    host.append(this.renderer.domElement);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 1.1), this.selection);
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(-8, 20, 12);
    this.scene.add(sun);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02; // never go under the floor
    this.controls.addEventListener('change', () => this.invalidate());

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setMode('rotate'); this.gizmo.setSpace('world');
    let size = 0.4; try { const v = Number(localStorage.getItem(SIZE_KEY)); if (v >= 0.15 && v <= 1.5) size = v; } catch { /* private mode */ }
    this.gizmo.setSize(size);
    this.gizmo.addEventListener('change', () => this.invalidate());
    this.gizmo.addEventListener('dragging-changed', (e) => {
      const on = e.value === true; this.turning = on; this.controls.enabled = !on; // the camera must not orbit while a ring is turned
      if (on) this.snapStep(); else this.commitAim();
    });
    this.gizmo.addEventListener('objectChange', () => this.showAim());
    this.aimLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]), new THREE.LineBasicMaterial({ color: css('--c-red'), depthTest: false, transparent: true }));
    this.aimLine.renderOrder = 998; this.aimLine.visible = false;
    this.scene.add(this.proxy, this.aimLine, this.gizmo.getHelper());
    this.readout = h('div', { class: 'view3d-readout', dir: 'ltr', hidden: true });

    const ceil = h('input', { type: 'checkbox', checked: this.ceilings, onchange: (e: Event) => { this.ceilings = (e.target as HTMLInputElement).checked; this.rebuild(); } });
    const setMode = (model: boolean) => { this.editModel = model; this.rebuild(); };
    this.bothBtn = h('button', { class: 'btn', title: t('builder.view3d.modeBothTip'), onclick: () => setMode(false) }, t('builder.view3d.modeBoth'));
    this.modelBtn = h('button', { class: 'btn', title: t('builder.view3d.modeModelTip'), onclick: () => setMode(true) }, t('builder.view3d.modeModel'));
    const sizeInput = h('input', { type: 'range', min: '0.15', max: '1.5', step: '0.05', value: String(size), 'aria-label': t('builder.view3d.gizmoSize'), onchange: (e: Event) => { try { localStorage.setItem(SIZE_KEY, (e.target as HTMLInputElement).value); } catch { /* private mode */ } },
      oninput: (e: Event) => { this.gizmo.setSize(Number((e.target as HTMLInputElement).value)); this.invalidate(); } });
    this.lampTools = h('span', { class: 'view3d-lamp', hidden: true },
      this.bothBtn, this.modelBtn,
      h('button', { class: 'btn', onclick: () => { const id = this.lampId; if (id !== null) runEdit(this.store, (d) => updateFixtures(d, [id], { tilt: 0 })); } }, t('builder.view3d.aimDown')),
      h('label', {}, t('builder.view3d.gizmoSize'), sizeInput));
    this.bar = h('div', { class: 'view3d-bar' },
      h('button', { class: 'btn', onclick: () => this.fit() }, t('builder.view3d.fit')),
      h('button', { class: 'btn', onclick: () => this.top() }, t('builder.view3d.top')),
      h('label', {}, ceil, t('builder.view3d.ceilings')), this.lampTools);
    this.hint = h('div', { class: 'view3d-hint' }, t('builder.view3d.hint'));
    host.append(this.bar, this.hint, this.readout);

    const el = this.renderer.domElement;
    const onEl = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => { el.addEventListener(type, fn); this.cleanup.push(() => el.removeEventListener(type, fn)); };
    onEl('pointerdown', (e) => { this.down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; });
    onEl('pointerup', (e) => {
      const d = this.down; this.down = null;
      // a click, not a drag of the camera or of a ring (the ring being hovered is `gizmo.axis`)
      if (d && !this.turning && this.gizmo.axis === null && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) this.pick(e.clientX, e.clientY);
    });
    const onShift = (e: KeyboardEvent) => { if (e.key === 'Shift') { this.shift = e.type === 'keydown'; this.snapStep(); } };
    window.addEventListener('keydown', onShift); window.addEventListener('keyup', onShift);
    this.cleanup.push(() => { window.removeEventListener('keydown', onShift); window.removeEventListener('keyup', onShift); });

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.unsubscribe = store.subscribe((_s, c) => { if (c.has('plan') || c.has('selection') || c.has('theme') || c.has('levelId')) this.rebuild(); else if (c.has('snap')) this.snapStep(); });
    this.rebuild();
    this.fit();
  }

  dispose(): void {
    this.unsubscribe(); this.ro.disconnect(); cancelAnimationFrame(this.raf); this.controls.dispose();
    this.cleanup.forEach((f) => f()); this.clearGhost(); this.gizmo.detach(); this.gizmo.dispose(); this.aimLine.geometry.dispose(); (this.aimLine.material as THREE.Material).dispose();
    if (this.building) disposeObject(this.building);
    disposeObject(this.selection);
    this.renderer.dispose(); this.renderer.domElement.remove(); this.bar.remove(); this.hint.remove(); this.readout.remove();
  }

  private resize(): void {
    const w = Math.max(this.host.clientWidth, 1), hgt = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(w, hgt);
    this.camera.aspect = w / hgt; this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  private invalidate(): void { if (!this.raf) this.raf = requestAnimationFrame(() => this.frame()); }

  private frame(): void {
    this.raf = 0;
    const t0 = performance.now();
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.hooks.onFrame(performance.now() - t0, this.renderer.info.render.calls);
  }

  /** Rebuilds the building meshes, the floor grid and the selection highlight from the current plan. */
  private rebuild(): void {
    const { plan, levelId, selection } = this.store.state;
    const level = findLevel(plan, levelId);
    this.scene.background = css('--plan-bg');
    if (this.building) { this.scene.remove(this.building); disposeObject(this.building); this.building = null; }
    if (this.floorGrid) { this.scene.remove(this.floorGrid); this.floorGrid.geometry.dispose(); (this.floorGrid.material as THREE.Material).dispose(); }
    this.floorGrid = new THREE.GridHelper(200, 200, css('--plan-grid-major'), css('--plan-grid'));
    this.floorGrid.position.y = -(level?.slab ?? 0.2) - 0.005;
    this.scene.add(this.floorGrid);
    if (level) {
      this.building = buildLevelGroup(plan, level, { floor: css('--view3d-floor'), wall: css('--view3d-wall'), ceiling: css('--view3d-ceiling'), slab: css('--view3d-slab'), door: css('--view3d-door'), frame: css('--view3d-frame'), glass: css('--view3d-glass') }, [], () => this.rebuild());
      const ceiling = this.building.getObjectByName('ceiling');
      if (ceiling) ceiling.visible = this.ceilings;
      this.building.add(buildFixtures(plan, level, this.store.state.selection, this.camera.position, () => this.rebuild(), this.editModel));
      applyLod(this.building, () => this.rebuild());
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.autoUpdate = false; // nothing moves between edits: draw the shadows once per rebuild
      this.renderer.shadowMap.needsUpdate = true;
      this.building.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || m.userData.noShadow) return;
        m.receiveShadow = true;
        m.castShadow = !(Array.isArray(m.material) ? m.material : [m.material]).some((x) => x.transparent);
      });
      this.scene.add(this.building);
    }
    disposeObject(this.selection); this.selection.clear();
    for (const room of level?.rooms.filter((r) => selection.includes(r.id)) ?? []) {
      const ring = roomRing(plan, room);
      if (!ring) continue;
      const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: css('--c-red'), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
      mesh.position.y = 0.01;
      this.selection.add(mesh);
    }
    this.syncGizmo();
    this.invalidate();
  }

  // ---- fixture picking and the rotation gizmo ------------------------------------------------

  /** Where a fixture's light is, in the coordinates of the level group. */
  private lampPoint(row: readonly number[]): THREE.Vector3 {
    const { plan } = this.store.state, level = plan.levels[row[F.lvl]];
    return new THREE.Vector3(row[F.x], fixtureY(plan, row) - (level ? levelElevation(plan, level.id) : 0), row[F.z]);
  }

  /** Selects the fixture nearest to the click on the screen (within a few pixels); a click on nothing drops a fixture selection. */
  private pick(clientX: number, clientY: number): void {
    const { plan, levelId, selection } = this.store.state;
    const li = plan.levels.findIndex((l) => l.id === levelId), box = this.renderer.domElement.getBoundingClientRect();
    let best: number | null = null, bestD = PICK_PX;
    const v = new THREE.Vector3();
    for (const row of plan.fixtures?.rows ?? []) {
      if (row[F.lvl] !== li) continue;
      v.copy(this.lampPoint(row)).project(this.camera);
      if (v.z < -1 || v.z > 1) continue; // behind the camera
      const d = Math.hypot(((v.x + 1) / 2) * box.width + box.left - clientX, ((1 - v.y) / 2) * box.height + box.top - clientY);
      if (d < bestD) { bestD = d; best = row[F.id]; }
    }
    if (best !== null) this.store.set({ selection: [fixtureSelectionId(best)] });
    else if (selection.some((s) => parseFixtureId(s) !== null)) this.store.set({ selection: [] });
  }

  private clearGhost(): void { if (this.ghost) { this.proxy.remove(this.ghost); this.ghost = null; } }

  /** Puts the gizmo on the one selected fixture of this level (or removes it). It starts turned as the light is aimed, or, in "Model only", as the model stands. */
  private syncGizmo(): void {
    if (this.turning) return;
    const { plan, levelId, selection } = this.store.state;
    const id = selection.length === 1 ? parseFixtureId(selection[0]) : null;
    const row = id !== null ? findRow(plan, id) : undefined;
    if (!row || plan.levels[row[F.lvl]]?.id !== levelId) {
      this.lampId = null; this.modelMode = false; this.clearGhost(); this.gizmo.detach(); this.aimLine.visible = false; this.readout.hidden = true; this.lampTools.hidden = true;
      this.hint.textContent = t('builder.view3d.hint');
      return;
    }
    const type = plan.fixtures!.types[row[F.t]], asset = plan.models?.[type.model ?? ''];
    this.lampId = row[F.id];
    this.modelMode = this.editModel && !!asset;
    this.proxy.position.copy(this.lampPoint(row));
    this.proxy.quaternion.copy(this.modelMode ? modelQuat(type, row) : aimQuat(row));
    this.clearGhost();
    const root = this.modelMode && asset ? modelRoot(asset, () => this.rebuild()) : null;
    if (root && asset) { // a live copy of the model: it turns with the rings, the stored model changes on release
      const holder = new THREE.Group();
      holder.position.y = -asset.size[1] / 2;
      holder.add(root.clone(true));
      this.proxy.add(holder); this.ghost = holder;
    }
    this.proxy.updateMatrixWorld(true);
    if (this.gizmo.object !== this.proxy) this.gizmo.attach(this.proxy);
    this.snapStep();
    this.drawAim();
    this.lampTools.hidden = false;
    this.bothBtn.classList.toggle('btn--primary', !this.modelMode); this.modelBtn.classList.toggle('btn--primary', this.modelMode);
    this.modelBtn.disabled = !asset;
    this.readout.hidden = false; this.readout.textContent = this.modelMode ? this.fixText(type.modelRot ?? [0, 0, 0]) : `Pan ${row[F.pan]}°  Tilt ${row[F.tilt]}°`;
    this.hint.textContent = t(this.modelMode ? 'builder.view3d.modelHint' : 'builder.view3d.lampHint');
  }

  private fixText(r: readonly number[]): string { return `Model fix  X ${r[0]}°  Y ${r[1]}°  Z ${r[2]}°`; }

  /** The model's own correction implied by where the rings have turned it: the turn from the aim to the model, as X, Y, Z degrees. */
  private currentFix(): [number, number, number] {
    const row = this.lampId !== null ? findRow(this.store.state.plan, this.lampId) : undefined;
    if (!row) return [0, 0, 0];
    const e = new THREE.Euler().setFromQuaternion(aimQuat(row).invert().multiply(this.proxy.quaternion), 'XYZ');
    const d = (r: number) => Math.round((r * 180) / Math.PI * 10) / 10 + 0;
    return [d(e.x), d(e.y), d(e.z)];
  }

  /** Snap on = the rings step by 15 degrees; holding Shift turns freely. */
  private snapStep(): void { this.gizmo.setRotationSnap(this.store.state.snap && !this.shift ? SNAP : null); }

  /** The red line from the fixture along its aim, so the direction can be seen while the rings turn. */
  private drawAim(): void {
    const row = this.lampId !== null ? findRow(this.store.state.plan, this.lampId) : undefined;
    const dir = this.modelMode && row ? new THREE.Vector3(...fixtureAim(row)) : new THREE.Vector3(0, -1, 0).applyQuaternion(this.proxy.quaternion); // in "Model only" the line stays on the light
    const pos = this.aimLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, this.proxy.position.x, this.proxy.position.y, this.proxy.position.z);
    pos.setXYZ(1, this.proxy.position.x + dir.x * 1.5, this.proxy.position.y + dir.y * 1.5, this.proxy.position.z + dir.z * 1.5);
    pos.needsUpdate = true; this.aimLine.geometry.computeBoundingSphere();
    this.aimLine.visible = true;
  }

  private currentAim(): { pan: number; tilt: number } {
    const row = this.lampId !== null ? findRow(this.store.state.plan, this.lampId) : undefined;
    const d = new THREE.Vector3(0, -1, 0).applyQuaternion(this.proxy.quaternion);
    return panTiltFromAim([d.x, d.y, d.z], row?.[F.pan] ?? 0);
  }

  private showAim(): void {
    this.drawAim();
    if (this.modelMode) { this.readout.textContent = this.fixText(this.currentFix()); return; }
    const { pan, tilt } = this.currentAim();
    this.readout.textContent = `Pan ${pan}°  Tilt ${tilt}°`;
  }

  /** The ring was released: store the new direction (one undo step). A turn that leaves the direction as it was snaps the gizmo back. */
  private commitAim(): void {
    const id = this.lampId, row = id !== null ? findRow(this.store.state.plan, id) : undefined;
    if (id === null || !row) return;
    if (this.modelMode) {
      const fix = this.currentFix(), type = this.store.state.plan.fixtures!.types[row[F.t]], was = type.modelRot ?? [0, 0, 0];
      if (fix.every((v, i) => v === was[i])) { this.syncGizmo(); return; }
      const index = row[F.t];
      const done = runEdit(this.store, (d) => updateFixtureType(d, index, { modelRot: fix }));
      if (!done.ok) this.syncGizmo();
      return;
    }
    const { pan, tilt } = this.currentAim();
    if (pan === row[F.pan] && tilt === row[F.tilt]) { this.syncGizmo(); return; }
    const done = runEdit(this.store, (d) => updateFixtures(d, [id], { pan, tilt }));
    if (!done.ok) this.syncGizmo();
  }

  private extent(): { center: THREE.Vector3; radius: number } {
    const { plan, levelId } = this.store.state;
    const level = findLevel(plan, levelId);
    const pts: Vec2[] = [...(level?.rooms ?? []).flatMap((r) => roomRing(plan, r) ?? []), ...(level?.props ?? []).flatMap((p) => propFootprint(plan, p) ?? [])];
    if (!pts.length) return { center: new THREE.Vector3(5, 0, 3), radius: 8 };
    const b = bbox(pts);
    return { center: new THREE.Vector3((b.minX + b.maxX) / 2, 1, (b.minZ + b.maxZ) / 2), radius: Math.max(Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2, 2) };
  }

  fit(): void {
    const { center, radius } = this.extent();
    const d = (radius * 1.3) / Math.sin((this.camera.fov * Math.PI) / 360);
    this.controls.target.copy(center);
    this.camera.position.copy(center).add(new THREE.Vector3(0.55, 0.8, 0.9).normalize().multiplyScalar(d));
    this.camera.far = Math.max(2000, d * 10); this.camera.updateProjectionMatrix();
    this.controls.update(); this.invalidate();
  }

  top(): void {
    const { center, radius } = this.extent();
    const d = (radius * 1.3) / Math.sin((this.camera.fov * Math.PI) / 360);
    this.controls.target.copy(center);
    this.camera.position.set(center.x, center.y + d, center.z + 0.001);
    this.controls.update(); this.invalidate();
  }
}
