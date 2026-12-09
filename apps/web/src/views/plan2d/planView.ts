/**
 * The 2D plan canvas (three.js, orthographic camera).
 *
 * What it does: draws the grid, the rooms, the wall band and the selection; pans, zooms, picks rooms;
 * puts room names and edge lengths in an HTML layer (the browser shapes Arabic text correctly there).
 *
 * Why it is cheap: it renders only when something changed (render on demand), the camera is plain
 * numbers (viewTransform.ts), and the HTML labels are repositioned with transforms, not re-created.
 * Plan content is rebuilt whole on every edit for now; Step 5 replaces that with dirty-room rebuilds in a worker.
 *
 * Coordinates: a plan point [x, z] is drawn at three.js (x, -z), so plan z grows downward on screen.
 */
import { deleteSelected, moveSelected, selectAllRooms, selectedRooms } from '../../ui/selectionTools';
import { applyDrag, dragMoves, hitWall, insertCorner, type WallHit } from '../../tools/wallEdit';
import { removeCorner } from '../../tools/removeCorner';
import { bounds, underlay } from '../../import/dxf';
import * as THREE from 'three';
import { bbox, centroid, findLevel, pointInPolygon, propFootprint, roomRing, signedArea, wallRegion, type Id, type Room, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../../state/store';
import { formatWithUnit } from '../../units';
import { pickName, t } from '../../i18n';
import { createDrawTool } from '../../tools/drawRoom';
import { createRoomTool } from '../../tools/roomBySize';
import { snapPoint, type Snapped } from '../../tools/snap';
import { emptyOverlay, type Tool } from '../../tools/types';
import { toast } from '../../ui/toast';
import { edgeFrame, moveRooms, openingDepths, type Opening } from '@holoforge/plan-kernel';
import { drawerHooks } from '../../ui/panels';
import { createFixtureTool } from '../../tools/fixtureTool';
import { F as FX, fixtureAim, fixtureSelectionId, findRow, parseFixtureId, moveFixtures, updateProp } from '@holoforge/plan-kernel';
import { createOpeningTool } from '../../tools/openingTool';
import { createAttachTool } from '../../tools/attachRoom';
import { createDivideTool } from '../../tools/divideRoom';
import { runEdit } from '../../ui/actions';
import { fitBox, gridSteps, panBy, screenToWorld, worldToScreen, zoomAt, type Box, type View } from './viewTransform';

export interface PlanHooks {
  onCursor(x: number, z: number): void;
  onFrame(ms: number, calls: number, scale: number): void;
}
interface OpeningEntry { o: Opening; quad: Vec2[]; lines: Vec2[][] }
interface Entry { room: Room; ring: Vec2[]; area: number; centre: Vec2; box: Box }

const cssColor = (name: string): THREE.Color => new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim());
const pt = (x: number, z: number, y = 0) => new THREE.Vector3(x, -z, y);

export class PlanView {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
  private grid = new THREE.Group();
  private content = new THREE.Group();
  private labels = document.createElement('div');
  private entries: Entry[] = [];
  private openingEntries: OpeningEntry[] = [];
  private labelEls = new Map<Id, HTMLElement>();
  private dimEls: HTMLElement[] = [];
  private overlayGroup = new THREE.Group();
  private overlayLabels: { el: HTMLElement; at: Vec2 }[] = [];
  private overlayDirty = true;
  private tool: Tool | null = null;
  private shift = false;
  private lastRaw: Vec2 = [0, 0];
  private grab: { ids: Id[]; start: Vec2; base: Vec2; delta: Vec2 } | null = null;
  private ghostRings: Vec2[][] = [];
  /** The clicked model, which shows its handles: corners scale it, the round knob turns it. */
  private activeProp: Id | null = null;
  private gizmo: { mode: 'scale' | 'rotate'; start: Vec2; scale: number; rotationY: number; next: { scale: number; rotationY: number } } | null = null;

  private handles() {
    const { plan, levelId } = this.store.state;
    const prop = findLevel(plan, levelId)?.props.find((p) => p.id === this.activeProp);
    if (!prop || this.tool) return null;
    const shown = { ...prop, ...this.gizmo?.next }, ring = propFootprint(plan, shown);
    if (!ring) return null;
    const px = 1 / this.view.scale, top: Vec2 = [(ring[0]![0] + ring[1]![0]) / 2, (ring[0]![1] + ring[1]![1]) / 2];
    const knob: Vec2 = [top[0] - Math.sin(shown.rotationY) * 28 * px, top[1] - Math.cos(shown.rotationY) * 28 * px];
    return { prop, ring, top, knob, px };
  }
  private view: View;
  private contentDirty = true;
  private gridDirty = true;
  private raf = 0;
  private spaceDown = false;
  private unsubscribe: () => void;
  private ro: ResizeObserver;
  private cleanup: (() => void)[] = [];

  constructor(private host: HTMLElement, private store: Store, private hooks: PlanHooks, initial?: View) {
    this.view = initial ?? { cx: 5, cz: 3, scale: 40, width: 1, height: 1 };
    this.camera.position.z = 5;
    this.scene.add(this.grid, this.content, this.overlayGroup);
    if (underlay) {
      const pos = new Float32Array((underlay.length / 2) * 3);
      for (let i = 0, j = 0; i < underlay.length; i += 2, j += 3) { pos[j] = underlay[i]!; pos[j + 1] = underlay[i + 1]!; }
      const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x8a8a8a, depthTest: false }));
      lines.frustumCulled = false;
      this.scene.add(lines);
      this.cleanup.push(() => { geo.dispose(); lines.material.dispose(); });
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = 'plan-canvas';
    this.labels.className = 'plan-labels';
    this.ghostRings = [];
    host.append(this.renderer.domElement, this.labels);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.bindPointer();
    this.unsubscribe = store.subscribe((_s, changed) => {
      if (changed.has('tool')) this.syncTool();
      if (changed.has('plan') || changed.has('selection') || changed.has('unit') || changed.has('lang') || changed.has('theme') || changed.has('levelId')) {
        this.contentDirty = true;
        if (changed.has('theme')) this.gridDirty = true;
        this.invalidate();
      }
    });
    this.syncTool();
    if (!initial) this.fit();
    this.invalidate();
  }

  getView(): View { return this.view; }

  dispose(): void {
    this.unsubscribe(); this.ro.disconnect(); cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    this.tool?.dispose();
    this.clearGroup(this.grid); this.clearGroup(this.content); this.clearGroup(this.overlayGroup);
    this.renderer.dispose(); this.renderer.domElement.remove(); this.labels.remove();
  }

  /** Fits the view to every room (plus a wall thickness of margin); falls back to a 12 x 8 m window. */
  fit(): void {
    this.refreshEntries();
    const t = this.store.state.plan.wallThickness;
    const level = findLevel(this.store.state.plan, this.store.state.levelId);
    const propBoxes = (level?.props ?? []).flatMap((p) => { const r = propFootprint(this.store.state.plan, p); return r ? [bbox(r)] : []; });
    const boxes = [...this.entries.map((e) => e.box), ...propBoxes];
    if (underlay) {
      const [minX, minY, maxX, maxY] = bounds(underlay);
      boxes.push({ minX, minZ: -maxY, maxX, maxZ: -minY });
    }
    const box: Box = boxes.length
      ? { minX: Math.min(...boxes.map((b) => b.minX)) - t, minZ: Math.min(...boxes.map((b) => b.minZ)) - t, maxX: Math.max(...boxes.map((b) => b.maxX)) + t, maxZ: Math.max(...boxes.map((b) => b.maxZ)) + t }
      : { minX: -1, minZ: -1, maxX: 11, maxZ: 7 };
    this.setView(fitBox(this.view, box));
  }

  zoomBy(factor: number): void { this.setView(zoomAt(this.view, this.view.width / 2, this.view.height / 2, factor)); }

  // ---- view and frame loop -------------------------------------------------------------------

  private setView(v: View): void { this.view = v; this.gridDirty = true; this.invalidate(); }

  private resize(): void {
    const w = Math.max(this.host.clientWidth, 1), h = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(w, h);
    this.view = { ...this.view, width: w, height: h };
    this.gridDirty = true; this.invalidate();
  }

  private invalidate(): void { if (!this.raf) this.raf = requestAnimationFrame(() => this.frame()); }

  private frame(): void {
    this.raf = 0;
    const t0 = performance.now();
    this.renderer.setClearColor(cssColor('--plan-bg'));
    if (this.contentDirty) { this.rebuildContent(); this.contentDirty = false; }
    if (this.gridDirty) { this.rebuildGrid(); this.gridDirty = false; }
    if (this.overlayDirty) { this.rebuildOverlay(); this.overlayDirty = false; }
    const { cx, cz, scale, width, height } = this.view;
    const hw = width / 2 / scale, hh = height / 2 / scale;
    Object.assign(this.camera, { left: -hw, right: hw, top: hh, bottom: -hh });
    this.camera.position.set(cx, -cz, 5);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    this.positionLabels();
    this.hooks.onFrame(performance.now() - t0, this.renderer.info.render.calls, scale);
  }

  // ---- building the scene --------------------------------------------------------------------

  private clearGroup(g: THREE.Group): void {
    for (const child of [...g.children]) {
      g.remove(child);
      (child as THREE.Mesh).geometry?.dispose();
      const m = (child as THREE.Mesh).material as THREE.Material | undefined;
      m?.dispose();
    }
  }

  private refreshEntries(): void {
    const { plan, levelId } = this.store.state;
    const level = findLevel(plan, levelId);
    this.entries = [];
    for (const room of level?.rooms ?? []) {
      const ring = roomRing(plan, room);
      if (ring) this.entries.push({ room, ring, area: signedArea(ring), centre: centroid(ring), box: this.box(ring) });
    }
    this.openingEntries = level ? this.buildOpeningEntries(level) : [];
  }

  /** For each door/window: the rectangle it cuts out of the wall, and the symbol lines (leaf and swing arc for doors, glass lines for windows). */
  private buildOpeningEntries(level: NonNullable<ReturnType<typeof findLevel>>): OpeningEntry[] {
    const { plan } = this.store.state;
    const depths = openingDepths(plan, level);
    const out: OpeningEntry[] = [];
    for (const o of level.openings) {
      const f = edgeFrame((id) => plan.vertices[id], o.edge);
      if (!f) continue;
      const depth = depths.get(o.id) ?? plan.wallThickness;
      const P = (u: number, d: number): Vec2 => [f.a[0] + f.dir[0] * u + f.out[0] * d, f.a[1] + f.dir[1] * u + f.out[1] * d];
      const u0 = o.offset, u1 = o.offset + o.width;
      const lines: Vec2[][] = [];
      if (o.type === 'window') {
        for (const d of [0, depth / 2, depth]) lines.push([P(u0, d), P(u1, d)]);
      } else {
        const hingeU = o.hinge === 'start' ? u0 : u1, along = o.hinge === 'start' ? 1 : -1, into = o.swing === 'in' ? -1 : 1;
        const hinge = P(hingeU, 0);
        const at = (a: number): Vec2 => [hinge[0] + (f.dir[0] * along * Math.cos(a) + f.out[0] * into * Math.sin(a)) * o.width, hinge[1] + (f.dir[1] * along * Math.cos(a) + f.out[1] * into * Math.sin(a)) * o.width];
        lines.push([hinge, at(Math.PI / 2)]);
        lines.push(Array.from({ length: 13 }, (_, i) => at((i / 12) * (Math.PI / 2))));
      }
      out.push({ o, quad: [P(u0, 0), P(u1, 0), P(u1, depth), P(u0, depth)], lines });
    }
    return out;
  }

  private box(ring: Vec2[]): Box { return bbox(ring); }

  private shape(outer: readonly Vec2[], holes: readonly (readonly Vec2[])[] = []): THREE.Shape {
    const s = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    return s;
  }

  private mesh(shape: THREE.Shape, color: THREE.Color, y: number, opacity = 1): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: opacity < 1, opacity }));
    m.position.z = y;
    return m;
  }

  private outline(ring: readonly Vec2[], color: THREE.Color, y: number): THREE.LineLoop {
    return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring.map(([x, z]) => pt(x, z, y))), new THREE.LineBasicMaterial({ color }));
  }

  private rebuildContent(): void {
    this.clearGroup(this.content);
    this.refreshEntries();
    const { plan, levelId, selection } = this.store.state;
    const level = findLevel(plan, levelId);
    const fill = cssColor('--plan-room'), line = cssColor('--plan-line'), wall = cssColor('--plan-wall'), red = cssColor('--c-red');
    for (const prop of level?.props ?? []) { // imported GLB models: their footprint, under the rooms
      const ring = propFootprint(plan, prop);
      if (!ring) continue;
      this.content.add(this.mesh(this.shape(ring), red, prop.reference ? 0.05 : 0.35, prop.reference ? 0.08 : 0.18));
      this.content.add(this.outline(ring, red, prop.reference ? 0.06 : 0.36));
    }
    for (const e of this.entries) {
      const selected = selection.includes(e.room.id);
      const floorMat = plan.materials?.[e.room.finish?.floor ?? ''];
      this.content.add(this.mesh(this.shape(e.ring), floorMat ? new THREE.Color(floorMat.color) : fill, 0.1, floorMat ? 0.85 : 1));
      if (selected) this.content.add(this.mesh(this.shape(e.ring), red, 0.15, 0.22));
    }
    if (level) for (const poly of wallRegion(plan, level)) this.content.add(this.mesh(this.shape(poly.outer, poly.holes), wall, 0.2));
    for (const e of this.entries) this.content.add(this.outline(e.ring, selection.includes(e.room.id) ? red : line, 0.3));
    for (const oe of this.openingEntries) {
      const on = selection.includes(oe.o.id);
      this.content.add(this.mesh(this.shape(oe.quad), fill, 0.25));
      this.content.add(this.outline(oe.quad, on ? red : line, 0.32));
      for (const l of oe.lines) this.content.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(l.map(([x, z]) => pt(x, z, 0.35))), new THREE.LineBasicMaterial({ color: on ? red : line })));
    }
    const li = plan.levels.findIndex((l) => l.id === levelId);
    for (const r of plan.fixtures?.rows ?? []) {
      if (r[FX.lvl] !== li) continue;
      const x = r[FX.x], z = r[FX.z], color = selection.includes(fixtureSelectionId(r[FX.id])) ? red : line, [ax, , az] = fixtureAim(r);
      const ring = Array.from({ length: 16 }, (_, i) => [x + 0.12 * Math.cos((i * Math.PI) / 8), z + 0.12 * Math.sin((i * Math.PI) / 8)] as [number, number]);
      this.content.add(this.outline(ring, color, 0.4));
      this.content.add(this.outline([[x, z], [x + ax * 0.35, z + az * 0.35]], color, 0.4));
    }
    this.rebuildLabels();
  }

  /** Line segments for the grid: minor lines, major lines and the origin axes, only for the visible area. */
  private rebuildGrid(): void {
    this.clearGroup(this.grid);
    const { cx, cz, scale, width, height } = this.view;
    const { minor, major } = gridSteps(scale);
    const x0 = cx - width / 2 / scale, x1 = cx + width / 2 / scale, z0 = cz - height / 2 / scale, z1 = cz + height / 2 / scale;
    const minorPts: THREE.Vector3[] = [], majorPts: THREE.Vector3[] = [];
    const lines = (from: number, to: number, vertical: boolean) => {
      for (let i = Math.ceil(from / minor); i * minor <= to; i++) {
        const v = i * minor, isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6;
        const target = isMajor ? majorPts : minorPts;
        if (vertical) target.push(pt(v, z0), pt(v, z1)); else target.push(pt(x0, v), pt(x1, v));
      }
    };
    lines(x0, x1, true); lines(z0, z1, false);
    const add = (pts: THREE.Vector3[], color: THREE.Color, y: number) => {
      if (!pts.length) return;
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
      lines.position.z = y;
      this.grid.add(lines);
    };
    add(minorPts, cssColor('--plan-grid'), 0);
    add(majorPts, cssColor('--plan-grid-major'), 0.01);
    add([pt(x0, 0), pt(x1, 0), pt(0, z0), pt(0, z1)], cssColor('--c-red'), 0.02);
  }

  // ---- active tool and its overlay -----------------------------------------------------------

  private redrawOverlay = (): void => { this.overlayDirty = true; this.invalidate(); };

  /** Creates or removes the active tool when the person picks another one. */
  private syncTool(): void {
    const id = this.store.state.tool;
    if (this.tool?.id === id) return;
    this.tool?.dispose();
    const make: Record<string, () => Tool> = {
      room: () => createRoomTool(this.store, this.redrawOverlay),
      draw: () => createDrawTool(this.store, this.redrawOverlay, () => this.view.scale),
      attach: () => createAttachTool(this.store, this.redrawOverlay),
      cut: () => createDivideTool(this.store, this.redrawOverlay),
      door: () => createOpeningTool(this.store, this.redrawOverlay, () => this.view.scale, 'door'),
      window: () => createOpeningTool(this.store, this.redrawOverlay, () => this.view.scale, 'window'),
      fixture: () => createFixtureTool(this.store, this.redrawOverlay),
    };
    this.tool = make[id]?.() ?? null;
    this.renderer.domElement.classList.toggle('is-tool', this.tool !== null);
    if (this.tool) {
      this.host.append(this.tool.card());
      (document.activeElement as HTMLElement | null)?.blur();
      if (this.tool.id === 'room') this.tool.card().querySelector('input')?.focus();
    }
    this.redrawOverlay();
  }

  private hover: Vec2 = [0, 0];

  private snapped(raw: Vec2, shift: boolean): Snapped {
    const { plan, snap } = this.store.state;
    const near: Vec2[] = []; // drawing endpoints within 15 px of the cursor
    if (underlay && snap) {
      const r = 15 / this.view.scale;
      for (let i = 0; i < underlay.length; i += 2) if (Math.abs(underlay[i]! - raw[0]) < r && Math.abs(-underlay[i + 1]! - raw[1]) < r) near.push([underlay[i]!, -underlay[i + 1]!]);
    }
    return snapPoint(raw, {
      vertices: [...Object.values(plan.vertices), ...(this.tool?.snapPoints() ?? []), ...near], scale: this.view.scale,
      step: gridSteps(this.view.scale).minor, enabled: snap, from: this.tool?.anchor(), constrain: shift && this.tool?.anchor() !== undefined,
    });
  }

  private rebuildOverlay(): void {
    this.clearGroup(this.overlayGroup);
    for (const el of this.overlayLabels) el.el.remove();
    this.overlayLabels = [];
    const o = this.tool?.overlay() ?? emptyOverlay();
    for (const pts of this.ghostRings) o.polys.push({ pts, closed: true, tone: 'ghost' });
    const hd = this.handles();
    if (hd) {
      const dot = ([x, z]: Vec2, n: number) => Array.from({ length: n }, (_, i): Vec2 => [x + 6 * hd.px * Math.cos(((i + 0.5) * 2 * Math.PI) / n), z + 6 * hd.px * Math.sin(((i + 0.5) * 2 * Math.PI) / n)]);
      o.polys.push({ pts: hd.ring, closed: true, tone: 'ghost' }, { pts: [hd.top, hd.knob], closed: false, tone: 'ghost' }, { pts: dot(hd.knob, 16), closed: true, tone: 'ghost' });
      for (const c of hd.ring) o.polys.push({ pts: dot(c, 4), closed: true, tone: 'ghost' });
    }
    const red = cssColor('--c-red');
    for (const poly of o.polys) {
      const geo = new THREE.BufferGeometry().setFromPoints(poly.pts.map(([x, z]) => pt(x, z, 0.5)));
      if (poly.closed) {
        this.overlayGroup.add(this.mesh(this.shape(poly.pts), red, 0.45, 0.16));
        this.overlayGroup.add(new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color: red })));
      } else if (poly.tone === 'bad') {
        const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: red, dashSize: 0.15, gapSize: 0.1 }));
        line.computeLineDistances(); this.overlayGroup.add(line);
      } else this.overlayGroup.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: red })));
    }
    const dotsAt = (pts: Vec2[], size: number, color: THREE.Color) => {
      if (!pts.length) return;
      this.overlayGroup.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts.map(([x, z]) => pt(x, z, 0.6))), new THREE.PointsMaterial({ color, size, sizeAttenuation: false })));
    };
    dotsAt(o.dots, 7, red);
    if (o.marker) dotsAt([[o.marker.x, o.marker.z]], o.marker.kind === 'vertex' ? 12 : 6, o.marker.kind === 'vertex' ? cssColor('--plan-label') : red);
    for (const l of o.labels) {
      const el = document.createElement('div');
      el.className = 'dim-label'; el.textContent = l.text;
      this.labels.append(el); this.overlayLabels.push({ el, at: l.at });
    }
  }

  // ---- dragging rooms with the select tool ---------------------------------------------------

  private startGrab(screen: [number, number], shift: boolean): void {
    const [wx, wz] = screenToWorld(this.view, screen[0], screen[1]);
    const hd = this.handles();
    if (hd) {
      const near = (p: Vec2) => Math.hypot(p[0] - wx, p[1] - wz) <= 10 * hd.px;
      const mode = near(hd.knob) ? 'rotate' : hd.ring.some(near) ? 'scale' : null;
      if (mode) { const { scale, rotationY } = hd.prop; this.gizmo = { mode, start: [wx, wz], scale, rotationY, next: { scale, rotationY } }; return; }
    }
    this.activeProp = null;
    this.redrawOverlay();
    const id = this.pick(wx, wz);
    if (id === undefined || this.entries.some((e) => e.room.id === id)) { // a model lies on the floor: it wins over the room
      const { plan, levelId } = this.store.state;
      const prop = [...(findLevel(plan, levelId)?.props ?? [])].reverse().find((p) => { const ring = !p.reference && propFootprint(plan, p); return ring && pointInPolygon([wx, wz], ring); });
      if (prop) { this.activeProp = prop.id; this.store.set({ selection: [] }); this.redrawOverlay(); this.grab = { ids: [`pr:${prop.id}`], start: [wx, wz], base: [prop.position[0], prop.position[2]], delta: [0, 0] }; return; }
    }
    if (id === undefined) return;
    if (id.startsWith('fx:')) {
      const cur = this.store.state.selection;
      if (!cur.includes(id)) { if (shift) return; this.store.set({ selection: [id] }); }
      const lamp = findRow(this.store.state.plan, parseFixtureId(id)!)!;
      const lamps = this.store.state.selection.filter((s) => s.startsWith('fx:'));
      this.grab = { ids: [id, ...lamps.filter((s) => s !== id)], start: [wx, wz], base: [lamp[FX.x], lamp[FX.z]], delta: [0, 0] };
      return;
    }
    if (this.openingEntries.some((e) => e.o.id === id)) { if (!shift) this.store.set({ selection: [id] }); return; }
    const sel = this.store.state.selection;
    if (!sel.includes(id) && !shift) this.store.set({ selection: [id] });
    const ids = this.store.state.selection.includes(id) ? [...this.store.state.selection] : [id];
    const first = this.entries.find((e) => e.room.id === ids[0]);
    if (first) this.grab = { ids, start: [wx, wz], base: [first.box.minX, first.box.minZ], delta: [0, 0] };
  }

  /** While dragging, the first room's top-left corner snaps (grid or another room's corner); every moving room shares that offset. */
  private updateGrab(world: Vec2): void {
    const g = this.grab!;
    const moving = new Set(this.entries.filter((e) => g.ids.includes(e.room.id)).flatMap((e) => e.room.ring));
    const others = Object.entries(this.store.state.plan.vertices).filter(([id]) => !moving.has(id)).map(([, v]) => v);
    const snapped = snapPoint([g.base[0] + world[0] - g.start[0], g.base[1] + world[1] - g.start[1]], { vertices: others, scale: this.view.scale, step: gridSteps(this.view.scale).minor, enabled: this.store.state.snap });
    g.delta = [snapped.x - g.base[0], snapped.z - g.base[1]];
    this.ghostRings = this.entries.filter((e) => g.ids.includes(e.room.id)).map((e) => e.ring.map(([x, z]) => [x + g.delta[0], z + g.delta[1]] as Vec2));
    for (const s of g.ids) {
      const prop = s.startsWith('pr:') ? findLevel(this.store.state.plan, this.store.state.levelId)?.props.find((p) => p.id === s.slice(3)) : undefined;
      const ring = prop && propFootprint(this.store.state.plan, prop);
      if (ring) this.ghostRings.push(ring.map(([x, z]) => [x + g.delta[0], z + g.delta[1]] as Vec2));
      const n = parseFixtureId(s), r = n === null ? undefined : findRow(this.store.state.plan, n);
      if (r) this.ghostRings.push(Array.from({ length: 16 }, (_, i) => [r[FX.x] + g.delta[0] + 0.12 * Math.cos((i * Math.PI) / 8), r[FX.z] + g.delta[1] + 0.12 * Math.sin((i * Math.PI) / 8)] as Vec2));
    }
    this.hooks.onCursor(snapped.x, snapped.z);
    this.redrawOverlay();
  }

  private commitGrab(): void {
    const g = this.grab!;
    this.grab = null; this.ghostRings = [];
    if (g.delta[0] !== 0 || g.delta[1] !== 0) runEdit(this.store, (p) => g.ids[0].startsWith('pr:') ? (() => {
      const prop = p.levels.flatMap((l) => l.props).find((q) => q.id === g.ids[0].slice(3))!;
      return updateProp(p, prop.id, { position: [prop.position[0] + g.delta[0], prop.position[1], prop.position[2] + g.delta[1]] });
    })() : g.ids[0].startsWith('fx:') ? moveFixtures(p, g.ids.map((s) => parseFixtureId(s)!), g.delta[0], g.delta[1]) : moveRooms(p, g.ids, g.delta[0], g.delta[1]));
    this.redrawOverlay();
  }

  // ---- HTML label layer ----------------------------------------------------------------------

  private rebuildLabels(): void {
    this.labels.replaceChildren();
    this.labelEls.clear(); this.dimEls = [];
    const { selection, unit } = this.store.state;
    for (const e of this.entries) {
      const el = document.createElement('div');
      el.className = 'room-label' + (selection.includes(e.room.id) ? ' is-selected' : '');
      const name = document.createElement('span'); name.className = 'room-label__name'; name.textContent = pickName(e.room.name, e.room.id);
      const area = document.createElement('span'); area.className = 'room-label__area'; area.textContent = `${e.area.toFixed(1)} m²`;
      el.append(name, area);
      this.labels.append(el); this.labelEls.set(e.room.id, el);
    }
    for (const e of this.entries.filter((x) => selection.includes(x.room.id))) {
      e.ring.forEach((a, i) => {
        const b = e.ring[(i + 1) % e.ring.length];
        const el = document.createElement('div');
        el.className = 'dim-label'; el.textContent = formatWithUnit(Math.hypot(b[0] - a[0], b[1] - a[1]), unit);
        el.dataset.ax = String(a[0]); el.dataset.az = String(a[1]); el.dataset.bx = String(b[0]); el.dataset.bz = String(b[1]);
        this.labels.append(el); this.dimEls.push(el);
      });
    }
  }

  private positionLabels(): void {
    const v = this.view;
    for (const e of this.entries) {
      const el = this.labelEls.get(e.room.id);
      if (!el) continue;
      const [sx, sy] = worldToScreen(v, e.centre[0], e.centre[1]);
      const sizePx = Math.sqrt(Math.abs(e.area)) * v.scale;
      el.style.display = sizePx < 56 ? 'none' : '';
      el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
    }
    for (const l of this.overlayLabels) {
      const [sx, sy] = worldToScreen(v, l.at[0], l.at[1]);
      l.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
    }
    for (const el of this.dimEls) {
      const [ax, az, bx, bz] = ['ax', 'az', 'bx', 'bz'].map((k) => Number(el.dataset[k]));
      const [sx, sy] = worldToScreen(v, (ax + bx) / 2, (az + bz) / 2);
      el.style.display = Math.hypot(bx - ax, bz - az) * v.scale < 44 ? 'none' : '';
      el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
    }
  }

  // ---- pointer and keyboard ------------------------------------------------------------------

  /** Room under a world point: the last one drawn wins, matching what is on top on screen. */
  private pick(x: number, z: number): Id | undefined {
    const pad = 6 / this.view.scale; // openings are thin, so give them a few pixels of slack
    const li = this.store.state.plan.levels.findIndex((l) => l.id === this.store.state.levelId);
    const lamp = this.store.state.plan.fixtures?.rows.find((r) => r[FX.lvl] === li && Math.hypot(r[FX.x] - x, r[FX.z] - z) <= Math.max(0.12, pad));
    if (lamp) return fixtureSelectionId(lamp[FX.id]);
    for (const oe of this.openingEntries) {
      const xs = oe.quad.map((p) => p[0]), zs = oe.quad.map((p) => p[1]);
      if (x >= Math.min(...xs) - pad && x <= Math.max(...xs) + pad && z >= Math.min(...zs) - pad && z <= Math.max(...zs) + pad) return oe.o.id;
    }
    for (let i = this.entries.length - 1; i >= 0; i--) if (pointInPolygon([x, z], this.entries[i].ring)) return this.entries[i].room.id;
    return undefined;
  }

  private bindPointer(): void {
    const track = (e: PointerEvent) => { this.hover = screenToWorld(this.view, e.offsetX, e.offsetY); };
    this.renderer.domElement.addEventListener('pointermove', track);
    // Wall and corner dragging. Capture phase, so it wins over room dragging when the pointer is on a wall.
    const canvas = this.renderer.domElement;
    let wall: { hit: WallHit; from: Vec2; preview: THREE.LineSegments } | null = null;
    const moves = () => dragMoves(this.store.state.plan, wall!.hit, wall!.from, this.hover, this.store.state.snap);
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.tool || this.spaceDown || e.shiftKey || e.ctrlKey || e.metaKey) return;
      track(e);
      const hit = hitWall(this.store.state.plan, this.store.state.levelId, this.hover, 8 / this.view.scale);
      if (!hit) return;
      e.stopImmediatePropagation(); e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const preview = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xeb1b26, depthTest: false }));
      preview.frustumCulled = false; preview.renderOrder = 10;
      this.scene.add(preview);
      wall = { hit, from: [...this.hover] as Vec2, preview };
      this.store.set({ selection: [hit.room] });
    }, true);
    canvas.addEventListener('pointermove', (e) => {
      if (!wall) return;
      e.stopImmediatePropagation(); track(e);
      const next = moves(), { plan } = this.store.state;
      const ring = findLevel(plan, this.store.state.levelId)?.rooms.find((r) => r.id === wall!.hit.room)?.ring ?? [];
      const pts = ring.flatMap((id, i) => [id, ring[(i + 1) % ring.length]!]).map((id) => { const p = next.get(id) ?? plan.vertices[id]!; return new THREE.Vector3(p[0], -p[1], 0); });
      wall.preview.geometry.setFromPoints(pts);
      this.invalidate();
    }, true);
    canvas.addEventListener('pointerup', (e) => {
      if (!wall) return;
      e.stopImmediatePropagation(); track(e);
      const next = moves(), moved = Math.hypot(this.hover[0] - wall.from[0], this.hover[1] - wall.from[1]) > 3 / this.view.scale;
      this.scene.remove(wall.preview); wall.preview.geometry.dispose(); wall = null;
      if (moved) runEdit(this.store, (p) => applyDrag(p, next));
      this.invalidate();
    }, true);
    const el = this.renderer.domElement;
    let drag: { x: number; y: number; moved: number; pan: boolean } | null = null;
    const local = (e: PointerEvent | WheelEvent): [number, number] => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn as EventListener, opts); this.cleanup.push(() => target.removeEventListener(type, fn as EventListener));
    };

    on(el, 'contextmenu', (e) => e.preventDefault());
    on(el, 'wheel', (e) => { e.preventDefault(); const [sx, sy] = local(e); this.setView(zoomAt(this.view, sx, sy, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))); this.redrawOverlay(); }, { passive: false });
    on(el, 'pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, moved: 0, pan: e.button === 1 || e.button === 2 || this.spaceDown };
      if (!this.tool && !drag.pan && e.button === 0) this.startGrab(local(e), e.shiftKey);
    });
    on(el, 'pointermove', (e) => {
      const [sx, sy] = local(e);
      const [wx, wz] = screenToWorld(this.view, sx, sy);
      this.lastRaw = [wx, wz]; this.shift = e.shiftKey;
      if (this.tool && !drag?.pan) { const p = this.snapped([wx, wz], e.shiftKey); this.tool.move(p); this.hooks.onCursor(p.x, p.z); this.redrawOverlay(); }
      else this.hooks.onCursor(wx, wz);
      if (this.gizmo) {
        const g = this.gizmo, p = findLevel(this.store.state.plan, this.store.state.levelId)?.props.find((q) => q.id === this.activeProp);
        if (!p) return;
        const from: Vec2 = [g.start[0] - p.position[0], g.start[1] - p.position[2]], to: Vec2 = [wx - p.position[0], wz - p.position[2]];
        if (g.mode === 'scale') g.next.scale = Math.min(1000, Math.max(0.001, (g.scale * Math.hypot(...to)) / (Math.hypot(...from) || 1)));
        else {
          const turn = g.rotationY + Math.atan2(to[0], to[1]) - Math.atan2(from[0], from[1]), step = Math.PI / 12;
          const angle = this.store.state.snap && !e.shiftKey ? Math.round(turn / step) * step : turn;
          g.next.rotationY = Math.atan2(Math.sin(angle), Math.cos(angle));
        }
        this.redrawOverlay();
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) this.setView(panBy(this.view, dx, dy));
      else if (this.grab && drag.moved >= 5) this.updateGrab([wx, wz]);
    });
    on(el, 'pointerup', (e) => {
      if (this.gizmo) {
        const { next } = this.gizmo, id = this.activeProp!;
        this.gizmo = null; drag = null;
        runEdit(this.store, (p) => updateProp(p, id, next));
        this.redrawOverlay();
        return;
      }
      if (this.activeProp && drag && !drag.pan && drag.moved < 5) { this.grab = null; drag = null; return; } // a click on a model
      if (this.grab && drag && drag.moved >= 5) { this.commitGrab(); drag = null; return; }
      this.grab = null;
      if (drag && !drag.pan && drag.moved < 5 && this.tool) {
        const [sx, sy] = local(e);
        this.tool.click(this.snapped(screenToWorld(this.view, sx, sy), e.shiftKey));
        this.redrawOverlay();
      } else if (drag && !drag.pan && drag.moved < 5) {
        const [sx, sy] = local(e);
        const [wx, wz] = screenToWorld(this.view, sx, sy);
        const id = this.pick(wx, wz);
        const cur = this.store.state.selection;
        this.store.set({ selection: id === undefined ? [] : e.shiftKey ? (cur.includes(id) ? cur.filter((s) => s !== id) : [...cur, id]) : [id] });
      }
      drag = null;
    });
    on(window, 'keydown', (e) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
      const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if (arrow && !this.tool && this.store.state.selection.length && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1;
        runEdit(this.store, (p) => moveRooms(p, this.store.state.selection.filter((id) => this.entries.some((e) => e.room.id === id)), arrow[0] * step, arrow[1] * step));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && !this.tool) { e.preventDefault(); selectAllRooms(this.store); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.key === 'm' || e.key === 'M') && !this.tool && selectedRooms(this.store).length) { e.preventDefault(); void moveSelected(this.store); return; }
      if (this.tool?.key(e)) { e.preventDefault(); this.redrawOverlay(); return; }
      if (e.code === 'Space') { this.spaceDown = true; el.classList.add('is-panning'); e.preventDefault(); }
      else if (e.key === 'f' || e.key === 'F') { if (e.shiftKey) this.fit(); else this.store.set({ tool: 'fixture' }); }
      else if (e.code === 'KeyI' && !this.tool) {
        const hit = hitWall(this.store.state.plan, this.store.state.levelId, this.hover, 10 / this.view.scale);
        if (hit) this.store.edit((p) => { insertCorner(p, this.store.state.levelId, hit); });
      }
      else if (e.code === 'KeyX' && !this.tool) {
        let result = 'none';
        this.store.edit((p) => { result = removeCorner(p, this.store.state.levelId, this.hover, 15 / this.view.scale); });
        if (result === 'refused') toast(document.documentElement.lang === 'ar' ? 'لا يمكن حذف هذا الركن' : 'This corner cannot be removed', 'warn');
      }
      else if (e.key === 'g' || e.key === 'G') { this.store.set({ tool: 'select' }); drawerHooks.openModels(); }
      else if (e.key === 'v' || e.key === 'V') this.store.set({ tool: 'select' });
      else if (e.key === 'r' || e.key === 'R') this.store.set({ tool: 'room' });
      else if (e.key === 'p' || e.key === 'P') this.store.set({ tool: 'draw' });
      else if (e.key === 'a' || e.key === 'A') this.store.set({ tool: 'attach' });
      else if (e.key === 'c' || e.key === 'C') this.store.set({ tool: 'cut' });
      else if (e.key === 'd' || e.key === 'D') this.store.set({ tool: 'door' });
      else if (e.key === 'w' || e.key === 'W') this.store.set({ tool: 'window' });
      else if (e.key === 'Escape') { if (this.tool) this.store.set({ tool: 'select' }); else this.store.set({ selection: [] }); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !this.tool && this.store.state.selection.length) {
        deleteSelected(this.store);
      }
      else if (e.key === '+' || e.key === '=') this.zoomBy(1.25);
      else if (e.key === '-') this.zoomBy(0.8);
    });
    on(window, 'keyup', (e) => { if (e.code === 'Space') { this.spaceDown = false; el.classList.remove('is-panning'); } });
  }
}
