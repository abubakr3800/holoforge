/**
 * "Choose start" for the walk view: a top-down map of the current level. Click inside a room to put the start there, drag from the
 * spot to set the direction you will face, then "Start here". The choice is saved in the plan (`plan.start`), so it travels with the project.
 */
import { findLevel, pointInPolygon, roomRing, type Id, type Plan, type Vec2, type WalkStart } from '@holoforge/plan-kernel';
import type { Store } from '../../state/store';
import { t } from '../../i18n';
import { h } from '../../ui/dom';

/** The room of `level` that contains the point, if any. */
export function roomAt(plan: Plan, levelId: Id, x: number, z: number): Id | null {
  const level = findLevel(plan, levelId);
  for (const room of level?.rooms ?? []) {
    const ring = roomRing(plan, room);
    if (ring && pointInPolygon([x, z], ring)) return room.id;
  }
  return null;
}

/** The yaw that faces along a drag (dx, dz) on the plan. yaw 0 faces +z (down the map) and the camera looks along (sin yaw, cos yaw). */
export const yawFromDrag = (dx: number, dz: number): number => Math.atan2(dx, dz);

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface PickerHandle { close(): void }

export function openStartPicker(host: HTMLElement, store: Store, onClose: () => void): PickerHandle {
  const { plan, levelId } = store.state;
  const level = findLevel(plan, levelId);
  const rings: Vec2[][] = (level?.rooms ?? []).map((r) => roomRing(plan, r)).filter((r): r is Vec2[] => !!r);
  const all = rings.flat();
  const minX = Math.min(...all.map((p) => p[0])), maxX = Math.max(...all.map((p) => p[0]));
  const minZ = Math.min(...all.map((p) => p[1])), maxZ = Math.max(...all.map((p) => p[1]));
  const saved = plan.start && plan.start.level === levelId ? plan.start : undefined;
  let pick: { at: Vec2; room: Id; yaw: number } | null = saved?.at ? { at: saved.at, room: saved.room, yaw: saved.yaw ?? 0 } : null;
  let drag: { px: number; py: number } | null = null;

  const canvas = h('canvas', { class: 'walk-map' });
  const note = h('p', { class: 'hint' }, t('builder.walk.startHint'));
  const go = h('button', { class: 'btn btn--primary', disabled: !pick, onclick: () => apply() }, t('builder.walk.startHere'));
  const reset = h('button', { class: 'btn', disabled: !plan.start, onclick: () => { store.edit((p) => { delete p.start; }); close(); } }, t('builder.walk.startDefault'));
  const panel = h('div', { class: 'walk-pick__panel' },
    h('h2', { class: 'small-head' }, t('builder.walk.startTitle')), note, canvas,
    h('div', { class: 'walk-pick__actions' }, go, h('button', { class: 'btn', onclick: () => close() }, t('builder.walk.startCancel')), reset));
  const overlay = h('div', { class: 'walk-pick', role: 'dialog', 'aria-label': t('builder.walk.startTitle') }, panel);
  host.append(overlay);
  if (document.pointerLockElement) document.exitPointerLock();

  // map <-> plan
  let scale = 1, ox = 0, oz = 0;
  const layout = () => {
    const w = Math.max(240, Math.min(host.clientWidth - 80, 900)), hh = Math.max(200, Math.min(host.clientHeight - 200, 640));
    canvas.width = Math.round(w * devicePixelRatio); canvas.height = Math.round(hh * devicePixelRatio);
    canvas.style.width = `${w}px`; canvas.style.height = `${hh}px`;
    const pad = 24 * devicePixelRatio;
    scale = Math.min((canvas.width - 2 * pad) / Math.max(maxX - minX, 0.1), (canvas.height - 2 * pad) / Math.max(maxZ - minZ, 0.1));
    ox = (canvas.width - scale * (maxX - minX)) / 2 - scale * minX;
    oz = (canvas.height - scale * (maxZ - minZ)) / 2 - scale * minZ;
  };
  const toMap = (x: number, z: number): Vec2 => [ox + x * scale, oz + z * scale];
  const toPlan = (e: PointerEvent): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return [(((e.clientX - r.left) / r.width) * canvas.width - ox) / scale, (((e.clientY - r.top) / r.height) * canvas.height - oz) / scale];
  };

  const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const draw = () => {
    const c = canvas.getContext('2d')!;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = css('--view3d-floor'); c.strokeStyle = css('--text'); c.lineWidth = 2 * devicePixelRatio; c.lineJoin = 'round';
    for (const ring of rings) {
      c.beginPath();
      ring.forEach((p, i) => { const [x, y] = toMap(p[0], p[1]); if (i) c.lineTo(x, y); else c.moveTo(x, y); });
      c.closePath(); c.fill(); c.stroke();
    }
    if (!pick) return;
    const [x, y] = toMap(pick.at[0], pick.at[1]), k = devicePixelRatio, len = 34 * k, dx = Math.sin(pick.yaw), dz = Math.cos(pick.yaw);
    c.strokeStyle = css('--c-red'); c.fillStyle = css('--c-red'); c.lineWidth = 3 * k;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx * len, y + dz * len); c.stroke();
    c.beginPath(); c.moveTo(x + dx * (len + 9 * k), y + dz * (len + 9 * k)); c.lineTo(x + dx * len - dz * 6 * k, y + dz * len + dx * 6 * k); c.lineTo(x + dx * len + dz * 6 * k, y + dz * len - dx * 6 * k); c.closePath(); c.fill();
    c.beginPath(); c.arc(x, y, 7 * k, 0, Math.PI * 2); c.fill();
    c.strokeStyle = css('--c-white'); c.lineWidth = 2 * k; c.stroke();
  };

  canvas.addEventListener('pointerdown', (e) => {
    const at = toPlan(e), room = roomAt(store.state.plan, levelId, at[0], at[1]);
    if (!room) { note.textContent = t('builder.walk.startOutside'); return; }
    note.textContent = t('builder.walk.startHint');
    pick = { at: [round2(at[0]), round2(at[1])], room, yaw: pick?.yaw ?? 0 };
    drag = { px: e.clientX, py: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    go.disabled = false; draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || !pick || Math.hypot(e.clientX - drag.px, e.clientY - drag.py) < 6) return; // a small wobble is a click, not a turn
    const to = toPlan(e);
    pick.yaw = round2(yawFromDrag(to[0] - pick.at[0], to[1] - pick.at[1]));
    draw();
  });
  const release = () => { drag = null; };
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);

  const apply = () => {
    if (!pick) return;
    const start: WalkStart = { level: levelId, room: pick.room, at: pick.at, yaw: pick.yaw };
    store.edit((p) => { p.start = start; });
    close();
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); else if (e.key === 'Enter' && pick) apply(); e.stopPropagation(); };
  window.addEventListener('keydown', onKey, true);
  const ro = new ResizeObserver(() => { layout(); draw(); }); ro.observe(host);
  let closed = false;
  function close() { if (closed) return; closed = true; window.removeEventListener('keydown', onKey, true); ro.disconnect(); overlay.remove(); onClose(); }

  layout(); draw();
  return { close };
}
