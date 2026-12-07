/**
 * Divide room (C). Move over a room and click to put a wall there. Tab switches between a vertical and a horizontal wall.
 * The wall takes one wall thickness out of the room, so the two new rooms are exactly one wall apart.
 */
import { VertexIndex, bbox, divideRoom, roomRing, type DivideResult, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { t } from '../i18n';
import { h } from '../ui/dom';
import { showIssues, toast } from '../ui/toast';
import { roomAt } from './pick';
import type { Snapped } from './snap';
import { emptyOverlay, type Overlay, type Tool } from './types';

export function createDivideTool(store: Store, redraw: () => void): Tool {
  let axis: 'x' | 'z' = 'x';
  let cursor: Snapped | null = null;
  const label = h('p', { class: 'hint' });
  const sync = () => { label.textContent = t(axis === 'x' ? 'builder.toolcard.vertical' : 'builder.toolcard.horizontal'); };
  sync();
  const card = h('div', { class: 'tool-card' }, h('h2', { class: 'small-head' }, t('builder.toolcard.divideTitle')), label, h('p', { class: 'hint' }, t('builder.toolcard.divideHint')));

  const target = () => (cursor ? roomAt(store.state.plan, store.state.levelId, cursor.x, cursor.z) : undefined);

  return {
    id: 'cut',
    card: () => card,
    anchor: () => undefined,
    snapPoints: () => [],
    move(p) { cursor = p; },
    click(p) {
      cursor = p;
      const room = target();
      if (!room) return;
      const box: { result: ReturnType<typeof divideRoom> | null } = { result: null };
      store.edit((draft) => { box.result = divideRoom(draft, new VertexIndex(draft.vertices), room.id, axis, axis === 'x' ? p.x : p.z); });
      const r = box.result;
      if (!r) return;
      if (!r.ok) return showIssues(r.issues);
      const done = r as DivideResult;
      toast(t('builder.toast.divided', { count: done.rooms.length }));
      showIssues(done.warnings);
      store.set({ selection: done.rooms });
    },
    key(e) {
      if (e.key === 'Tab') { axis = axis === 'x' ? 'z' : 'x'; sync(); redraw(); return true; }
      return false;
    },
    overlay(): Overlay {
      const o = emptyOverlay();
      const room = target();
      const ring = room && roomRing(store.state.plan, room);
      if (!ring || !cursor) return o;
      const b = bbox(ring), half = store.state.plan.wallThickness / 2;
      const quad = (lo: number, hi: number): Vec2[] => axis === 'x'
        ? [[lo, b.minZ], [hi, b.minZ], [hi, b.maxZ], [lo, b.maxZ]] : [[b.minX, lo], [b.maxX, lo], [b.maxX, hi], [b.minX, hi]];
      const at = axis === 'x' ? cursor.x : cursor.z;
      o.polys.push({ pts: quad(at - half, at + half), closed: true, tone: 'ghost' });
      return o;
    },
    dispose() { card.remove(); },
  };
}
