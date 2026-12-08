/**
 * The 3D view: an orbit camera around the building. It rebuilds the level meshes when the plan changes
 * (in the main thread for now; Step 5+ moves this into a worker with dirty-room rebuilds) and renders on demand.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bbox, findLevel, propFootprint, roomRing, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../../state/store';
import { t } from '../../i18n';
import { h } from '../../ui/dom';
import { buildFixtures } from './fixtureScene';
import { buildLevelGroup, disposeObject } from './sceneBuilder';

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

    const ceil = h('input', { type: 'checkbox', checked: this.ceilings, onchange: (e: Event) => { this.ceilings = (e.target as HTMLInputElement).checked; this.rebuild(); } });
    this.bar = h('div', { class: 'view3d-bar' },
      h('button', { class: 'btn', onclick: () => this.fit() }, t('builder.view3d.fit')),
      h('button', { class: 'btn', onclick: () => this.top() }, t('builder.view3d.top')),
      h('label', {}, ceil, t('builder.view3d.ceilings')));
    this.hint = h('div', { class: 'view3d-hint' }, t('builder.view3d.hint'));
    host.append(this.bar, this.hint);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.unsubscribe = store.subscribe((_s, c) => { if (c.has('plan') || c.has('selection') || c.has('theme') || c.has('levelId')) this.rebuild(); });
    this.rebuild();
    this.fit();
  }

  dispose(): void {
    this.unsubscribe(); this.ro.disconnect(); cancelAnimationFrame(this.raf); this.controls.dispose();
    if (this.building) disposeObject(this.building);
    disposeObject(this.selection);
    this.renderer.dispose(); this.renderer.domElement.remove(); this.bar.remove(); this.hint.remove();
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
      this.building.add(buildFixtures(plan, level, this.store.state.selection, this.camera.position));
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
    this.invalidate();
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
