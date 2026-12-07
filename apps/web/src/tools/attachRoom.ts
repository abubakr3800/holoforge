/**
 * Attach room (A). Click the room to move, then click the room to attach it to. The side is chosen from where
 * the first room already is. The gap is exactly one wall thickness (and follows it) unless you untick the box.
 */
import { setAttach, type Id, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { pickName, t } from '../i18n';
import { runEdit } from '../ui/actions';
import { h } from '../ui/dom';
import { lengthField, selectField } from '../ui/fields';
import { toast } from '../ui/toast';
import { boxOfRoom, roomAt, sideOf } from './pick';
import type { Snapped } from './snap';
import { emptyOverlay, type Overlay, type Tool } from './types';
import { roomRing } from '@holoforge/plan-kernel';

export function createAttachTool(store: Store, redraw: () => void): Tool {
  let source: Id | null = null;
  let align: 'start' | 'center' | 'end' = 'start';
  let follow = true;
  let gap = 0.2;
  const hint = h('p', { class: 'hint' });
  const sync = () => { hint.textContent = t(source ? 'builder.toolcard.attachHint2' : 'builder.toolcard.attachHint1'); };
  sync();
  const gapField = lengthField({ label: t('builder.toolcard.gap'), valueM: gap, unit: store.state.unit, min: 0, max: 20, onCommit: (m) => { gap = m; } });
  const followBox = h('input', { type: 'checkbox', checked: true, onchange: (e: Event) => { follow = (e.target as HTMLInputElement).checked; gapField.toggleAttribute('hidden', follow); } });
  gapField.toggleAttribute('hidden', true);
  const card = h('div', { class: 'tool-card' },
    h('h2', { class: 'small-head' }, t('builder.toolcard.attachTitle')), hint,
    selectField(t('builder.toolcard.align'), [['start', t('builder.toolcard.alignStart')], ['center', t('builder.toolcard.alignCenter')], ['end', t('builder.toolcard.alignEnd')]], align, (v) => { align = v as typeof align; }),
    h('label', { class: 'check' }, followBox, t('builder.toolcard.followWall')), gapField);

  return {
    id: 'attach',
    card: () => card,
    anchor: () => undefined,
    snapPoints: () => [],
    move() { /* nothing to preview before the first click */ },
    click(p: Snapped) {
      const { plan, levelId } = store.state;
      const room = roomAt(plan, levelId, p.x, p.z);
      if (!room) { source = null; sync(); redraw(); return; }
      if (!source || source === room.id) { source = room.id; sync(); redraw(); return; }
      const moving = plan.levels.flatMap((l) => l.rooms).find((r) => r.id === source)!;
      const a = boxOfRoom(plan, moving), b = boxOfRoom(plan, room);
      if (!a || !b) return;
      const result = runEdit(store, (draft) => setAttach(draft, moving.id, { room: room.id, side: sideOf(a, b), align, offset: 0, gap: follow ? 'wall' : gap }));
      if (result.ok) { toast(t('builder.toast.attached', { name: pickName(moving.name, moving.id) })); store.set({ selection: [moving.id] }); }
      source = null; sync(); redraw();
    },
    key(e) { if (e.key === 'Escape' && source) { source = null; sync(); redraw(); return true; } return false; },
    overlay(): Overlay {
      const o = emptyOverlay();
      const room = source ? store.state.plan.levels.flatMap((l) => l.rooms).find((r) => r.id === source) : undefined;
      const ring = room && roomRing(store.state.plan, room);
      if (ring) o.polys.push({ pts: ring as Vec2[], closed: true, tone: 'ghost' });
      return o;
    },
    dispose() { card.remove(); },
  };
}
