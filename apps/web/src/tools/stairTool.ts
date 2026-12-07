/**
 * Stairs (S). Click where the flight starts (the bottom of the first step), move the mouse to aim it, click again to place it.
 * The number of steps comes from the height between the two levels. Pick the level it climbs to in the card; width in the card too.
 * Hold Shift for a 45 degree lock. Esc cancels the first click.
 */
import { findLevel, nextId, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { pickName } from '../i18n';
import { allStairs, stairGeometry, STAIR_WIDTH } from '../stairs/stairs';
import { tx } from '../lab/labText';
import { h } from '../ui/dom';
import { lengthField, selectField } from '../ui/fields';
import { toast } from '../ui/toast';
import type { Snapped } from './snap';
import { emptyOverlay, type Overlay, type Tool } from './types';

export function createStairTool(store: Store, redraw: () => void): Tool {
  let start: Vec2 | null = null, cursor: Vec2 = [0, 0], width = STAIR_WIDTH, to = '';

  const others = () => store.state.plan.levels.filter((l) => l.id !== store.state.levelId);
  /** The level the flight climbs to: the one picked in the card, else the next level up, else any other level. */
  const target = (): string | undefined => {
    const { plan, levelId } = store.state, i = plan.levels.findIndex((l) => l.id === levelId);
    return others().find((l) => l.id === to)?.id ?? plan.levels[i + 1]?.id ?? others()[0]?.id;
  };
  const angle = (): number => (start ? Math.atan2(cursor[1] - start[1], cursor[0] - start[0]) : 0);

  const place = () => {
    const dest = target(), from = store.state.levelId;
    if (!start || !dest) return;
    if (Math.hypot(cursor[0] - start[0], cursor[1] - start[1]) < 0.2) return;
    const stair = { start: [start[0], start[1]] as Vec2, direction: angle(), width, from, to: dest };
    if (!stairGeometry(store.state.plan, stair)) { toast(tx('Stairs need two levels at different heights', 'السلم محتاج دورين على ارتفاعين مختلفين'), 'error'); return; }
    let id = '';
    store.edit((p) => {
      id = nextId('s', allStairs(p).map((x) => x.stair.id));
      findLevel(p, from)?.stairs.push({ id, type: 'straight', ...stair });
    });
    toast(tx('Stairs added', 'تمت إضافة السلم'));
    store.set({ selection: [id] });
    start = null;
  };

  const levelSel = h('div', {});
  const buildCard = () => {
    levelSel.replaceChildren(others().length
      ? selectField(tx('Climbs to level', 'يطلع إلى الدور'), others().map((l) => [l.id, pickName(l.name, l.id)] as const), target() ?? '', (v) => { to = v; })
      : h('p', { class: 'hint' }, tx('Add a second level first (Levels tab).', 'ضيف دور تاني الأول (تبويب الأدوار).')));
  };
  buildCard();
  const card = h('div', { class: 'tool-card' },
    h('h2', { class: 'small-head' }, tx('Stairs', 'سلم')),
    levelSel,
    lengthField({ label: tx('Width', 'العرض'), valueM: width, unit: store.state.unit, min: 0.6, max: 5, onCommit: (m) => { width = m; redraw(); } }),
    h('p', { class: 'hint' }, tx('Click the bottom of the first step, move to aim, click again to place. The step count follows the height between the levels.', 'اضغط على أول درجة من تحت، حرّك للاتجاه، واضغط تاني للتثبيت. عدد الدرجات بيتحدد من فرق الارتفاع بين الدورين.')));

  return {
    id: 'stairs',
    card: () => card,
    anchor: () => start ?? undefined,
    snapPoints: () => [],
    move(p: Snapped) { cursor = [p.x, p.z]; },
    click(p: Snapped) { cursor = [p.x, p.z]; if (!start) start = [p.x, p.z]; else place(); },
    key(e) { if (e.key === 'Escape' && start) { start = null; return true; } return false; },
    overlay(): Overlay {
      const o = emptyOverlay();
      const dest = target();
      if (!start) { o.dots.push(cursor); return o; }
      o.dots.push(start);
      const g = dest ? stairGeometry(store.state.plan, { start, direction: angle(), width, from: store.state.levelId, to: dest }) : null;
      if (g) { o.polys.push({ pts: g.outline, closed: true, tone: 'ghost' }); for (const tr of g.treads) o.polys.push({ pts: [...tr], closed: false, tone: 'ghost' }); o.labels.push({ at: g.end, text: `${g.steps} × ${(g.riser * 100).toFixed(1)} cm` }); }
      else o.polys.push({ pts: [start, cursor], closed: false, tone: 'bad' });
      return o;
    },
    dispose() { card.remove(); },
  };
}
