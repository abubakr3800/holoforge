/** Fixture tool (F): click to place; IES upload; inspector for a selected fixture. */
import { F, addFixture, addFixtureType, addIesProfile, ensureFixtures, DEFAULT_TYPES, findRow, parseIes, removeFixtures, updateFixtures, fixtureSelectionId, type FixtureInput, type Vec2 } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { runEdit } from '../ui/actions';
import { h } from '../ui/dom';
import { numberField, selectField } from '../ui/fields';
import { toast } from '../ui/toast';
import { emptyOverlay, type Tool } from './types';

const ar = () => document.documentElement.lang === 'ar';
const tr = (a: string, e: string) => (ar() ? a : e);
const typesOf = (store: Store) => store.state.plan.fixtures?.types ?? DEFAULT_TYPES;
const typeSelect = (store: Store, value: number, on: (i: number) => void) =>
  selectField(tr('نوع الكشاف', 'Fixture type'), typesOf(store).map((x, i) => [String(i), ar() ? x.name.ar ?? x.name.en ?? x.id : x.name.en ?? x.id] as const), String(value), (v) => on(Number(v)));

/** Reads an .ies file into a NEW type (copied from `base`), so other fixtures keep their light. */
function iesInput(store: Store, base: () => number, done: (type: number) => void): HTMLElement {
  const input = h('input', { type: 'file', accept: '.ies', onchange: async (ev: Event) => {
    const el = ev.target as HTMLInputElement, file = el.files?.[0];
    if (!file) return;
    const name = file.name.replace(/\.ies$/i, '');
    const res = parseIes(await file.text(), `ies-${Date.now().toString(36)}`, name);
    el.value = '';
    if (!res.ok) { toast(res.message, 'warn'); return; }
    const p = res.profile;
    let index = -1;
    runEdit(store, (d) => {
      const from = ensureFixtures(d).types[base()];
      const stored = addIesProfile(d, p);
      if (!stored.ok) return stored;
      const r = addFixtureType(d, { ...from, size: [...from.size], name: { en: name, ar: name }, ies: p.id, omni: false, lumens: Math.round(p.lumens), watts: p.watts || from.watts, beam: Math.min(360, Math.max(1, p.beam)) });
      index = r.index ?? -1;
      return r;
    });
    if (index >= 0) { done(index); toast(`IES: ${name} · ${Math.round(p.lumens)} lm · ${Math.round(p.beam)}°`); }
  } });
  return h('label', { class: 'hint' }, tr('ارفع ملف IES', 'Upload IES file'), input);
}

export function createFixtureTool(store: Store, redraw: () => void): Tool {
  let type = 0, at: Vec2 | null = null;
  const card = h('div', { class: 'tool-card' });
  const render = () => card.replaceChildren(
    h('h2', { class: 'small-head' }, tr('الكشافات', 'Fixtures')),
    typeSelect(store, type, (i) => { type = i; }),
    iesInput(store, () => type, (i) => { type = i; render(); redraw(); }),
    h('p', { class: 'hint' }, tr('اضغط على المسقط لوضع الكشاف. Esc للخروج.', 'Click the plan to place. Esc to leave.')));
  render();
  return {
    id: 'fixture',
    card: () => card,
    anchor: () => undefined,
    snapPoints: () => [],
    move(p) { at = [p.x, p.z]; },
    click(p) {
      const level = store.state.plan.levels.findIndex((l) => l.id === store.state.levelId);
      let id: number | undefined;
      runEdit(store, (d) => { const r = addFixture(d, { type, level, x: p.x, z: p.z }); id = r.id; return r; });
      if (id !== undefined) store.set({ selection: [fixtureSelectionId(id)] });
    },
    key: () => false,
    overlay() {
      const o = emptyOverlay();
      if (at) o.dots.push(at);
      return o;
    },
    dispose() { card.remove(); },
  };
}

export function fixtureInspector(store: Store, id: number): HTMLElement {
  const row = findRow(store.state.plan, id);
  if (!row) return h('section', {});
  const set = (patch: Partial<FixtureInput>) => runEdit(store, (d) => updateFixtures(d, [id], patch));
  const num = (label: string, col: number, unit: string, min: number, max: number, key: 'x' | 'z' | 'h' | 'pan' | 'tilt' | 'dim') =>
    numberField({ label, value: Math.round(row[col] * 1000) / 1000, unit, min, max, onCommit: (v) => set({ [key]: v }) });
  const mounts = [tr('أرضي', 'Floor'), tr('حائط', 'Wall'), tr('سقف', 'Ceiling'), tr('معلق', 'Pendant')];
  return h('section', { class: 'group' },
    h('h2', { class: 'small-head' }, `${tr('كشاف', 'Fixture')} ${id}`),
    typeSelect(store, row[F.t], (i) => set({ type: i })),
    iesInput(store, () => row[F.t], (i) => set({ type: i })),
    selectField(tr('التركيب', 'Mount'), mounts.map((m, i) => [String(i), m] as const), String(row[F.mount]), (v) => set({ mount: Number(v) as 0 | 1 | 2 | 3 })),
    num('X', F.x, 'm', -10000, 10000, 'x'), num('Z', F.z, 'm', -10000, 10000, 'z'),
    num(row[F.mount] === 2 ? tr('النزول من السقف', 'Drop below ceiling') : row[F.mount] === 3 ? tr('طول الكابل', 'Cable length') : tr('الارتفاع من الأرض', 'Height above floor'), F.h, 'm', -2, 100, 'h'),
    num('Pan', F.pan, '°', -360, 360, 'pan'), num('Tilt', F.tilt, '°', 0, 180, 'tilt'),
    num(tr('الشدة (0-2)', 'Dim (0-2)'), F.dim, '×', 0, 2, 'dim'),
    h('button', { class: 'btn', onclick: () => set({ on: row[F.on] !== 1 }) }, row[F.on] === 1 ? tr('إطفاء', 'Turn off') : tr('تشغيل', 'Turn on')),
    h('button', { class: 'btn', onclick: () => { runEdit(store, (d) => removeFixtures(d, [id])); store.set({ selection: [] }); } }, tr('مسح', 'Delete')));
}
