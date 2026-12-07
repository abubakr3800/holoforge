/**
 * Draw room (P). Click corners one by one. While drawing you can also type a length (digits, then Enter)
 * to put the next corner exactly that far from the last one, in the direction of the cursor.
 * Shift locks the direction to 45 degrees. Click the first corner, or press Enter with 3+ corners, to finish.
 */
import { VertexIndex, createRoom, signedArea, validatePoints, type CreateRoomResult, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { pickName, t } from '../i18n';
import { formatWithUnit, parseLength } from '../units';
import { h } from '../ui/dom';
import { showIssues, toast } from '../ui/toast';
import { emptyOverlay, type Overlay, type Tool } from './types';
import type { Snapped } from './snap';

export function createDrawTool(store: Store, redraw: () => void, scale: () => number): Tool {
  const points: Vec2[] = [];
  let cursor: Snapped | null = null;
  let typed = '';

  const count = h('p', { class: 'hint' });
  const finishBtn = h('button', { class: 'btn btn--primary', onclick: () => finish() }, t('builder.toolcard.finish'));
  const card = h('div', { class: 'tool-card' }, h('h2', { class: 'small-head' }, t('builder.toolcard.drawTitle')), count, h('p', { class: 'hint' }, t('builder.toolcard.hintDraw')), finishBtn);
  const sync = () => { count.textContent = t('builder.toolcard.corners', { count: points.length }); finishBtn.toggleAttribute('disabled', points.length < 3); };
  sync();

  /** Where the next corner would go: the typed length along the cursor direction, or the snapped cursor. */
  const target = (): Vec2 | null => {
    if (!cursor) return null;
    const last = points[points.length - 1];
    const len = typed ? parseLength(typed, store.state.unit) : null;
    if (last && len !== null && len > 0) {
      const dx = cursor.x - last[0], dz = cursor.z - last[1], d = Math.hypot(dx, dz) || 1;
      return [Math.round((last[0] + (dx / d) * len) * 1000) / 1000, Math.round((last[1] + (dz / d) * len) * 1000) / 1000];
    }
    return [cursor.x, cursor.z];
  };

  const add = (p: Vec2) => { points.push(p); typed = ''; sync(); redraw(); };

  const finish = () => {
    if (points.length < 3) return;
    let result: CreateRoomResult = { ok: false, issues: [] };
    store.edit((p) => { result = createRoom(p, new VertexIndex(p.vertices), store.state.levelId, { points }); });
    if (!result.ok) return showIssues(result.issues); // keep the corners so the person can remove the last one and retry
    const ok = result as Extract<CreateRoomResult, { ok: true }>;
    toast(t('builder.toast.roomAdded', { name: pickName(ok.room.name, ok.room.id), area: Math.abs(signedArea(points)).toFixed(1) }));
    showIssues(ok.warnings);
    points.length = 0; typed = ''; sync();
    store.set({ selection: [ok.room.id] });
    redraw();
  };

  return {
    id: 'draw',
    card: () => card,
    anchor: () => points[points.length - 1],
    snapPoints: () => points.slice(0, 1),
    move(p) { cursor = p; },
    click(p) {
      const first = points[0];
      if (points.length >= 3 && first && Math.hypot(p.x - first[0], p.z - first[1]) <= 10 / scale()) return finish();
      const t2 = target();
      if (t2) add(t2);
    },
    key(e) {
      if (/^[0-9.,٠-٩٫]$/.test(e.key) && points.length > 0) { typed += e.key; redraw(); return true; }
      if (e.key === 'Backspace') { if (typed) typed = typed.slice(0, -1); else points.pop(); sync(); redraw(); return true; }
      if (e.key === 'Enter') {
        if (typed) { const t2 = target(); if (t2) add(t2); } else finish();
        return true;
      }
      if (e.key === 'Escape' && (points.length || typed)) { points.length = 0; typed = ''; sync(); redraw(); return true; }
      return false;
    },
    overlay(): Overlay {
      const o = emptyOverlay();
      const next = target();
      o.marker = cursor;
      o.dots = [...points];
      if (points.length) {
        const pts = next ? [...points, next] : [...points];
        const bad = pts.length >= 3 && validatePoints(pts).length > 0;
        o.polys.push({ pts, closed: false, tone: bad ? 'bad' : 'ghost' });
        if (pts.length >= 3) o.polys.push({ pts: [pts[pts.length - 1], pts[0]], closed: false, tone: 'ghost' });
        const last = points[points.length - 1];
        if (next) o.labels.push({ at: [(last[0] + next[0]) / 2, (last[1] + next[1]) / 2], text: typed ? `${typed} ${store.state.unit}` : formatWithUnit(Math.hypot(next[0] - last[0], next[1] - last[1]), store.state.unit) });
      }
      return o;
    },
    dispose() { card.remove(); },
  };
}
