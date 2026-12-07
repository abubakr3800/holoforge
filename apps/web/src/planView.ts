/**
 * PURPOSE   The 2D plan canvas: grid, axes, walls, rooms, labels, pan, zoom, picking and the "room by size" ghost.
 * WHY FAST  Draws only when something changed (requestAnimationFrame on demand); grid lines are skipped when denser
 *           than 10 px; labels are skipped for rooms too small to read.
 * GOTCHA    Plan axes are X (right) and Z (down on screen). The plan never mirrors in Arabic, only the panels do.
 *           Walls here are a preview (the room outline stroked outward by the wall thickness). The exact wall region
 *           with Clipper arrives with milestone E3.
 */
import { bbox, centroid, pointInPolygon, roomRing, signedArea, type Id, type Room, type Vec2 } from '@holoforge/plan-kernel';
import { S, addRoomBySize, fmt, level, select } from './store';
import { getLang } from './i18n';

const MIN_SCALE = 4, MAX_SCALE = 4000;

export class PlanView {
  readonly canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  /** World point at the centre of the screen, and pixels per metre. */
  cx = 5; cz = 3; scale = 66;
  mouse: Vec2 | null = null;           // world position under the pointer
  hover: Id | null = null;
  lastMs = 0;
  onMove: (() => void) | null = null;  // lets the status bar follow the pointer
  onNotice: ((kind: 'ok' | 'warn' | 'err', text: string) => void) | null = null;
  private dirty = false;
  private w = 1; private h = 1; private dpr = 1;
  private drag: { x: number; y: number; moved: boolean; pan: boolean } | null = null;
  private space = false;
  private colors = { room: '', hover: '', wall: '', grid: '', fg: '', fgDim: '', red: '#eb1b26' };

  constructor() {
    const c = this.canvas;
    new ResizeObserver(() => this.resize()).observe(c);
    c.addEventListener('pointerdown', (e) => this.down(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.up(e));
    c.addEventListener('pointerleave', () => { this.mouse = null; this.hover = null; this.invalidate(); this.onMove?.(); });
    c.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !isTyping(e)) { this.space = true; c.style.cursor = 'grab'; } });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { this.space = false; c.style.cursor = 'default'; } });
  }

  /** Re-reads theme colours from CSS (call after the theme changes), then redraws. */
  refreshColors(): void {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string) => cs.getPropertyValue(n).trim();
    this.colors = { room: v('--room'), hover: v('--room-hover'), wall: v('--wall'), grid: v('--grid'), fg: v('--fg'), fgDim: v('--fg-dim'), red: v('--red') };
    this.invalidate();
  }

  invalidate(): void {
    if (this.dirty) return;
    this.dirty = true;
    requestAnimationFrame(() => this.draw());
  }

  /** Moves the camera so every room is visible with a margin; an empty plan gets the default view. */
  fit(): void {
    const rooms = level().rooms, pts: Vec2[] = [];
    for (const r of rooms) { const ring = roomRing(S.plan, r); if (ring) pts.push(...ring); }
    if (!pts.length) { this.cx = 5; this.cz = 3; this.scale = 66; this.invalidate(); return; }
    const b = bbox(pts), pad = 1.5 + S.plan.wallThickness;
    const sx = this.w / (b.maxX - b.minX + pad * 2), sz = this.h / (b.maxZ - b.minZ + pad * 2);
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(sx, sz)));
    this.cx = (b.minX + b.maxX) / 2; this.cz = (b.minZ + b.maxZ) / 2;
    this.invalidate();
  }

  // --- coordinates ---------------------------------------------------------------------------
  private toScreen(x: number, z: number): Vec2 { return [(x - this.cx) * this.scale + this.w / 2, (z - this.cz) * this.scale + this.h / 2]; }
  private toWorld(px: number, py: number): Vec2 { return [(px - this.w / 2) / this.scale + this.cx, (py - this.h / 2) / this.scale + this.cz]; }
  private local(e: { clientX: number; clientY: number }): Vec2 { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  /** Where a new "room by size" would sit: its top-left corner snapped to 5 cm under the pointer. */
  ghostOrigin(): Vec2 | null {
    const m = this.mouse ?? [this.cx, this.cz];
    return [Math.round(m[0] / 0.05) * 0.05, Math.round(m[1] / 0.05) * 0.05];
  }

  // --- input ---------------------------------------------------------------------------------
  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
    this.invalidate();
  }

  private down(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
    const panning = e.button === 1 || e.button === 2 || this.space || (e.button === 0 && S.tool === 'select');
    this.drag = { x: e.clientX, y: e.clientY, moved: false, pan: panning };
  }

  private move(e: PointerEvent): void {
    const [px, py] = this.local(e);
    this.mouse = this.toWorld(px, py);
    const d = this.drag;
    if (d) {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 3) d.moved = true;
      if (d.moved && d.pan) {
        this.cx -= dx / this.scale; this.cz -= dy / this.scale;
        d.x = e.clientX; d.y = e.clientY;
        this.canvas.style.cursor = 'grabbing';
      }
    } else if (S.tool === 'select') {
      const h = this.pick(this.mouse);
      if (h !== this.hover) this.hover = h;
    }
    this.onMove?.();
    this.invalidate();
  }

  private up(e: PointerEvent): void {
    const d = this.drag; this.drag = null;
    this.canvas.style.cursor = this.space ? 'grab' : S.tool === 'roomSize' ? 'crosshair' : 'default';
    if (!d || d.moved || e.button !== 0 || this.space) return;
    if (S.tool === 'select') { select(this.mouse ? this.pick(this.mouse) : null); return; }
    this.placeRoom();
  }

  /** Drops the "room by size" rectangle where the ghost is. Used by a click and by Enter in the size bar. */
  placeRoom(): void {
    const origin = this.ghostOrigin(); if (!origin) return;
    const r = addRoomBySize(S.size.width, S.size.depth, origin);
    if (!r.ok) { this.onNotice?.('err', r.issues[0].code); return; }
    const overlap = r.warnings.find((w) => w.code === 'room.overlap');
    this.onNotice?.(overlap ? 'warn' : 'ok', overlap ? `room.overlap:${overlap.params?.area}` : 'created');
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const [px, py] = this.local(e), before = this.toWorld(px, py);
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * Math.exp(-e.deltaY * 0.0015)));
    const after = this.toWorld(px, py);               // keep the point under the cursor fixed
    this.cx += before[0] - after[0]; this.cz += before[1] - after[1];
    this.onMove?.(); this.invalidate();
  }

  /** Room under a world point (last drawn on top wins). O(rooms x corners). */
  private pick(p: Vec2): Id | null {
    const rooms = level().rooms;
    for (let i = rooms.length - 1; i >= 0; i--) {
      const ring = roomRing(S.plan, rooms[i]);
      if (ring && pointInPolygon(p, ring)) return rooms[i].id;
    }
    return null;
  }

  // --- drawing -------------------------------------------------------------------------------
  private draw(): void {
    const t0 = performance.now(), ctx = this.ctx, c = this.colors;
    this.dirty = false;
    if (!c.room) this.refreshColors();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.direction = 'ltr';                       // numbers and units read left-to-right even on the Arabic UI
    this.drawGrid();
    const rooms = level().rooms, rings = new Map<Id, Vec2[]>();
    for (const r of rooms) { const ring = roomRing(S.plan, r); if (ring) rings.set(r.id, ring); }
    // Walls first: every outline stroked 2t wide (t outward, t hidden under the room fill).
    ctx.lineJoin = 'miter'; ctx.strokeStyle = c.wall; ctx.lineWidth = Math.max(1, 2 * S.plan.wallThickness * this.scale);
    for (const ring of rings.values()) { this.path(ring); ctx.stroke(); }
    for (const r of rooms) this.drawRoom(r, rings.get(r.id));
    const sel = S.selected ? rooms.find((r) => r.id === S.selected) : null;
    if (sel && rings.get(sel.id)) this.drawDimensions(rings.get(sel.id)!);
    if (S.tool === 'roomSize' && this.mouse) this.drawGhost();
    this.lastMs = performance.now() - t0;
    this.onMove?.();
  }

  private path(ring: readonly Vec2[]): void {
    const ctx = this.ctx; ctx.beginPath();
    ring.forEach(([x, z], i) => { const [sx, sy] = this.toScreen(x, z); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
    ctx.closePath();
  }

  private drawGrid(): void {
    const ctx = this.ctx, g = this.colors.grid;
    const steps = [0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50, 100];
    const minor = steps.find((s) => s * this.scale >= 12) ?? 100, major = minor * (minor === 0.05 || minor === 0.5 || minor === 5 || minor === 50 ? 2 : 5);
    const [x0, z0] = this.toWorld(0, 0), [x1, z1] = this.toWorld(this.w, this.h);
    const line = (alpha: number, step: number) => {
      ctx.strokeStyle = `rgba(${g}, ${alpha})`; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { const sx = Math.round(this.toScreen(x, 0)[0]) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, this.h); }
      for (let z = Math.ceil(z0 / step) * step; z <= z1; z += step) { const sy = Math.round(this.toScreen(0, z)[1]) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(this.w, sy); }
      ctx.stroke();
    };
    line(0.07, minor); line(0.14, major);
    ctx.strokeStyle = this.colors.red; ctx.globalAlpha = 0.55; ctx.beginPath();   // origin axes in brand red
    const [ox, oz] = this.toScreen(0, 0);
    ctx.moveTo(Math.round(ox) + 0.5, 0); ctx.lineTo(Math.round(ox) + 0.5, this.h);
    ctx.moveTo(0, Math.round(oz) + 0.5); ctx.lineTo(this.w, Math.round(oz) + 0.5);
    ctx.stroke(); ctx.globalAlpha = 1;
  }

  private drawRoom(room: Room, ring: Vec2[] | undefined): void {
    if (!ring) return;
    const ctx = this.ctx, c = this.colors, selected = room.id === S.selected, hovered = room.id === this.hover;
    this.path(ring);
    ctx.fillStyle = hovered ? c.hover : c.room; ctx.fill();            // opaque base hides the inner half of the wall stroke
    if (selected) { ctx.fillStyle = 'rgba(235, 27, 38, 0.28)'; ctx.fill(); }
    if (selected) { ctx.strokeStyle = c.red; ctx.lineWidth = 1.5; ctx.stroke(); }
    const b = bbox(ring);
    if ((b.maxX - b.minX) * this.scale < 70 || (b.maxZ - b.minZ) * this.scale < 34) return;   // too small to label
    const [mx, mz] = centroid(ring), [sx, sy] = this.toScreen(mx, mz);
    const lang = getLang(), name = room.name[lang] || room.name.en || room.name.ar || room.id;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = selected ? c.red : c.fg;
    ctx.font = `500 14px ${lang === 'ar' ? "'IBM Plex Sans Arabic'" : 'Poppins'}, sans-serif`; ctx.fillText(name, sx, sy - 9);
    ctx.fillStyle = c.fgDim; ctx.font = `400 12px Poppins, sans-serif`;
    ctx.fillText(`${Math.abs(signedArea(ring)).toFixed(1)} m²`, sx, sy + 9);
  }

  /** Red length badges on each edge of the selected room (skipped for outlines with many corners). */
  private drawDimensions(ring: Vec2[]): void {
    if (ring.length > 12) return;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len * this.scale < 28) continue;
      const [sx, sy] = this.toScreen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      this.badge(`${fmt(len)} ${S.unit}`, sx, sy);
    }
  }

  private badge(text: string, x: number, y: number): void {
    const ctx = this.ctx; ctx.font = '500 11px Poppins, sans-serif';
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = this.colors.red; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 9, w, 18, 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y + 0.5);
  }

  private drawGhost(): void {
    const o = this.ghostOrigin(); if (!o) return;
    const ctx = this.ctx, { width, depth } = S.size;
    this.path([o, [o[0] + width, o[1]], [o[0] + width, o[1] + depth], [o[0], o[1] + depth]]);
    ctx.fillStyle = 'rgba(235, 27, 38, 0.18)'; ctx.fill();
    ctx.setLineDash([6, 4]); ctx.strokeStyle = this.colors.red; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
    const [sx, sy] = this.toScreen(o[0] + width / 2, o[1] + depth / 2);
    this.badge(`${fmt(width)} × ${fmt(depth)} ${S.unit}`, sx, sy);
  }
}

export function isTyping(e: Event): boolean {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
}
