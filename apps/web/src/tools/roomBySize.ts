/**
 * Room by size (R). Type width and depth in the card, move the cursor to see the room, click to place it.
 * Enter places it at the last cursor position. The tool stays active so several rooms can be placed in a row.
 */
import { VertexIndex, createRoomFromSize, roomFromSize, type CreateRoomResult, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { pickName, t } from '../i18n';
import { formatWithUnit } from '../units';
import { h } from '../ui/dom';
import { lengthField } from '../ui/fields';
import { showIssues, toast } from '../ui/toast';
import { emptyOverlay, type Overlay, type Tool } from './types';
import type { Snapped } from './snap';

export function createRoomTool(store: Store, redraw: () => void): Tool {
  let width = 6, depth = 4;
  let cursor: Vec2 = [0, 0];
  let seen = false;

  const place = () => {
    let result: CreateRoomResult = { ok: false, issues: [] };
    store.edit((p) => { result = createRoomFromSize(p, new VertexIndex(p.vertices), store.state.levelId, width, depth, cursor); });
    if (!result.ok) return showIssues(result.issues);
    const room = (result as Extract<CreateRoomResult, { ok: true }>).room;
    toast(t('builder.toast.roomAdded', { name: pickName(room.name, room.id), area: (width * depth).toFixed(1) }));
    showIssues((result as Extract<CreateRoomResult, { ok: true }>).warnings);
    store.set({ selection: [room.id] });
  };

  const field = (label: string, get: () => number, set: (m: number) => void) =>
    lengthField({ label, valueM: get(), unit: store.state.unit, min: 0.1, max: 200, onCommit: (m) => { set(m); redraw(); } });
  const card = h('div', { class: 'tool-card' },
    h('h2', { class: 'small-head' }, t('builder.toolcard.roomTitle')),
    h('div', { class: 'tool-card__row' }, field(t('builder.toolcard.width'), () => width, (m) => { width = m; }), field(t('builder.toolcard.depth'), () => depth, (m) => { depth = m; })),
    h('p', { class: 'hint' }, t('builder.toolcard.hintRoom')));
  card.addEventListener('keydown', (e) => { if (e.key === 'Enter') setTimeout(place, 0); }); // after the field has committed its value

  return {
    id: 'room',
    card: () => card,
    anchor: () => undefined,
    snapPoints: () => [],
    move(p: Snapped) { cursor = [p.x, p.z]; seen = true; },
    click(p: Snapped) { cursor = [p.x, p.z]; place(); },
    key: () => false,
    overlay(): Overlay {
      const o = emptyOverlay();
      if (!seen && cursor[0] === 0 && cursor[1] === 0) return o;
      const ring = roomFromSize(width, depth, cursor);
      o.polys.push({ pts: ring, closed: true, tone: 'ghost' });
      o.labels.push({ at: [cursor[0] + width / 2, cursor[1] + depth / 2], text: `${formatWithUnit(width, store.state.unit)} × ${formatWithUnit(depth, store.state.unit)}` });
      return o;
    },
    dispose() { card.remove(); },
  };
}
