/**
 * Fixture tool (F): click to place; inspector for a selected fixture.
 * Types are edited in the fixture library (ui/fixtureManager.ts): its IES file and GLB body are picked from what the project
 * already stores, so fixtures share one copy of each file. The inspector shows the type's sources too, as selects.
 */
import { F, addFixture, DEFAULT_TYPES, duplicateFixtureType, findRow, fixtureTypeUsage, removeFixtures, updateFixtures, fixtureSelectionId, type FixtureInput, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { runEdit } from '../ui/actions';
import { h } from '../ui/dom';
import { numberField, selectField } from '../ui/fields';
import { fixtureHooks, iesSelect, modelSelect, openFixtureManager, typeName } from '../ui/fixtureManager';
import { emptyOverlay, type Tool } from './types';

const ar = () => document.documentElement.lang === 'ar';
const tr = (a: string, e: string) => (ar() ? a : e);
const typesOf = (store: Store) => store.state.plan.fixtures?.types ?? DEFAULT_TYPES;
const typeSelect = (store: Store, value: number, on: (i: number) => void) =>
  selectField(tr('نوع الكشاف', 'Fixture type'), typesOf(store).map((x, i) => [String(i), typeName(x)] as const), String(value), (v) => on(Number(v)));

export function createFixtureTool(store: Store, redraw: () => void): Tool {
  const card = h('div', { class: 'tool-card' });
  const clamp = () => { fixtureHooks.type = Math.min(Math.max(0, fixtureHooks.type), typesOf(store).length - 1); };
  const render = () => {
    clamp();
    card.replaceChildren(
      h('h2', { class: 'small-head' }, tr('الكشافات', 'Fixtures')),
      typeSelect(store, fixtureHooks.type, (i) => { fixtureHooks.type = i; render(); }),
      h('button', { class: 'btn', onclick: () => openFixtureManager(store, fixtureHooks.type) }, tr('تعديل الأنواع (مكتبة الكشافات)', 'Edit types (fixture library)')),
      h('p', { class: 'hint' }, tr('اضغط على المسقط لوضع الكشاف. Esc للخروج.', 'Click the plan to place. Esc to leave.')));
  };
  render();
  const stop = store.subscribe((_s, changed) => { if (changed.has('plan')) render(); });
  let at: Vec2 | null = null;
  return {
    id: 'fixture',
    card: () => card,
    anchor: () => undefined,
    snapPoints: () => [],
    move(p) { at = [p.x, p.z]; },
    click(p) {
      clamp();
      const level = store.state.plan.levels.findIndex((l) => l.id === store.state.levelId);
      let id: number | undefined;
      runEdit(store, (d) => { const r = addFixture(d, { type: fixtureHooks.type, level, x: p.x, z: p.z }); id = r.id; return r; });
      if (id !== undefined) store.set({ selection: [fixtureSelectionId(id)] });
      redraw();
    },
    key: () => false,
    overlay() {
      const o = emptyOverlay();
      if (at) o.dots.push(at);
      return o;
    },
    dispose() { stop(); card.remove(); },
  };
}

export function fixtureInspector(store: Store, id: number): HTMLElement {
  const row = findRow(store.state.plan, id);
  if (!row) return h('section', {});
  const type = row[F.t], shared = fixtureTypeUsage(store.state.plan)[type] ?? 1;
  const set = (patch: Partial<FixtureInput>) => runEdit(store, (d) => updateFixtures(d, [id], patch));
  const num = (label: string, col: number, unit: string, min: number, max: number, key: 'x' | 'z' | 'h' | 'pan' | 'tilt' | 'dim') =>
    numberField({ label, value: Math.round(row[col] * 1000) / 1000, unit, min, max, onCommit: (v) => set({ [key]: v }) });
  const mounts = [tr('أرضي', 'Floor'), tr('حائط', 'Wall'), tr('سقف', 'Ceiling'), tr('معلق', 'Pendant')];
  /** Gives this fixture a copy of its type, so the type's sources can change for it alone (the files stay shared). */
  const ownType = () => {
    let i = -1;
    runEdit(store, (d) => { const r = duplicateFixtureType(d, type); i = r.index ?? -1; if (!r.ok) return r; return updateFixtures(d, [id], { type: i }); });
    if (i >= 0) openFixtureManager(store, i);
  };
  return h('section', { class: 'group' },
    h('h2', { class: 'small-head' }, `${tr('كشاف', 'Fixture')} ${id}`),
    typeSelect(store, type, (i) => set({ type: i })),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => openFixtureManager(store, type) }, tr('تعديل النوع…', 'Edit type…')),
      shared > 1 ? h('button', { class: 'btn', title: tr('نسخة من النوع للكشاف ده بس', 'A copy of the type for this fixture only'), onclick: ownType }, tr('نوع خاص بيه', 'Own type')) : null),
    iesSelect(store, type),
    modelSelect(store, type),
    shared > 1 ? h('p', { class: 'hint' }, tr(`الملف والموديل بيتغيروا لكل الـ ${shared} كشاف من النوع ده.`, `IES and body change for all ${shared} fixtures of this type.`)) : null,
    selectField(tr('التركيب', 'Mount'), mounts.map((m, i) => [String(i), m] as const), String(row[F.mount]), (v) => set({ mount: Number(v) as 0 | 1 | 2 | 3 })),
    num('X', F.x, 'm', -10000, 10000, 'x'), num('Z', F.z, 'm', -10000, 10000, 'z'),
    num(row[F.mount] === 2 ? tr('النزول من السقف', 'Drop below ceiling') : row[F.mount] === 3 ? tr('طول الكابل', 'Cable length') : tr('الارتفاع من الأرض', 'Height above floor'), F.h, 'm', -2, 100, 'h'),
    num('Pan', F.pan, '°', -360, 360, 'pan'), num('Tilt', F.tilt, '°', 0, 180, 'tilt'),
    num(tr('الشدة (0-2)', 'Dim (0-2)'), F.dim, '×', 0, 2, 'dim'),
    h('button', { class: 'btn', onclick: () => set({ on: row[F.on] !== 1 }) }, row[F.on] === 1 ? tr('إطفاء', 'Turn off') : tr('تشغيل', 'Turn on')),
    h('button', { class: 'btn', onclick: () => { runEdit(store, (d) => removeFixtures(d, [id])); store.set({ selection: [] }); } }, tr('مسح', 'Delete')));
}
