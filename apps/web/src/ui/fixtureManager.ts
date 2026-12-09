/**
 * The fixture library: every fixture type of the project in one dialog, to edit it rather than only place it.
 *
 *   left   the types, with how many fixtures use each and which sources (IES, GLB) they point at; "New type"
 *   right  the selected type: names, light (IES or beam, lumens, watts, CCT), body (GLB or simple shape, size, model fix),
 *          defaults for new placements, and Place / Duplicate / Delete
 *   bottom the sources stored in the project and their weight
 *
 * Sources are chosen from a select: the IES files and GLB models already in the project come first, "Upload..." last. Picking one
 * that is already there shares it (nothing is stored twice), and uploading a file that is already there reuses the stored copy.
 * The web app saves, sends and parses every stored file, so this is what keeps a design light. Sources no type uses are dropped.
 *
 * The dialog follows the store while open, so undo, the 3D gizmo and the inspector stay in step with it.
 */
import { readGlbFile } from '../import/glb';
import {
  F, MOUNT, DEFAULT_TYPES, ensureFixtures, addFixtureType, duplicateFixtureType, fixtureTypeUsage, parseIes, removeFixtureType, setFixtureIes, setFixtureModel,
  storeIesProfile, updateFixtureType, useFixtureModel, type FixtureType, type Mount,
} from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { runEdit } from './actions';
import { h } from './dom';
import { numberField, selectField, textField } from './fields';
import { openDialog } from './modal';
import { toast } from './toast';

const ar = () => document.documentElement.lang === 'ar';
const tr = (a: string, e: string) => (ar() ? a : e);
const UPLOAD = '__upload';
const kb = (bytes: number) => (bytes <= 0 ? '0 KB' : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
/** Rough stored weight of an IES profile (its tables as JSON). */
const iesBytes = (p: { v: number[]; h: number[]; cd: number[][] }) => JSON.stringify([p.v, p.h, p.cd]).length;
export const typeName = (t: FixtureType) => (ar() ? t.name.ar || t.name.en : t.name.en || t.name.ar) || t.id;

/** Set by the fixture tool: makes it place `type` next. */
export const fixtureHooks = { type: 0, place: (_type: number): void => {} };

/** A hidden file input, opened at once; `onFile` gets the chosen file. */
function pickFile(accept: string, onFile: (f: File) => void): void {
  const input = h('input', { type: 'file', accept, style: 'display:none' });
  input.addEventListener('change', () => { const f = input.files?.[0]; input.remove(); if (f) onFile(f); });
  document.body.append(input);
  input.click();
}

/** Reads an .ies file and gives it to type `index` (reusing an identical stored profile). */
export function uploadIesFor(store: Store, index: number): void {
  pickFile('.ies', async (file) => {
    const name = file.name.replace(/\.ies$/i, '');
    const res = parseIes(await file.text(), `ies-${Date.now().toString(36)}`, name);
    if (!res.ok) { toast(res.message, 'warn'); return; }
    let reused = false;
    runEdit(store, (d) => {
      const s = storeIesProfile(d, res.profile);
      if (!s.ok || !s.id) return s;
      reused = !!s.reused;
      return setFixtureIes(d, index, s.id);
    });
    toast(reused ? tr(`الملف ده موجود بالفعل: اتربط بالنسخة المحفوظة (${name})`, `Already in the project: linked to the stored copy (${name})`)
      : `IES: ${name} · ${Math.round(res.profile.lumens)} lm · ${Math.round(res.profile.beam)}°`);
  });
}

/** Reads a .glb and gives it to type `index` (an identical stored model is reused). */
export function uploadModelFor(store: Store, index: number): void {
  pickFile('.glb', async (file) => {
    try {
      const m = await readGlbFile(file);
      const before = Object.keys(store.state.plan.models ?? {}).length;
      store.edit((d) => { const bad = setFixtureModel(d, index, { name: file.name.replace(/\.glb$/i, ''), data: m.data, bytes: m.bytes, size: m.size }); if (bad) toast(bad); });
      if (Object.keys(store.state.plan.models ?? {}).length === before) toast(tr('الموديل ده موجود بالفعل: اتربط بالنسخة المحفوظة', 'Already in the project: linked to the stored copy'));
      else if (m.bytes > 2 * 1048576) toast(tr(`الموديل ${kb(m.bytes)}: موديل أخف هيخلي الويب أسرع`, `The model is ${kb(m.bytes)}: a lighter one keeps the web app fast`), 'warn');
    } catch (e) { toast((e as Error).message, 'warn'); }
  });
}

/** The IES source of a type: none (its own beam), a stored profile, or upload. */
export function iesSelect(store: Store, index: number): HTMLElement {
  const { plan } = store.state, t = plan.fixtures?.types[index];
  const users = (id: string) => (plan.fixtures?.types ?? []).filter((x) => x.ies === id).length;
  const opts: [string, string][] = [['', tr('بدون (زاوية الـ beam)', 'None (beam angle)')],
    ...Object.values(plan.ies ?? {}).map((p) => [p.id, `${p.name} · ${Math.round(p.lumens)} lm · ${Math.round(p.beam)}° · ${users(p.id)}×`] as [string, string]),
    [UPLOAD, tr('رفع ملف IES جديد…', 'Upload new IES file…')]];
  const field = selectField(tr('ملف IES', 'IES file'), opts, t?.ies ?? '', (v) => {
    if (v === UPLOAD) { (field.querySelector('select') as HTMLSelectElement).value = t?.ies ?? ''; uploadIesFor(store, index); return; }
    runEdit(store, (d) => setFixtureIes(d, index, v || null));
  });
  return field;
}

/** The body of a type: the simple shape, a model already in the project (fixture bodies and props alike), or upload. */
export function modelSelect(store: Store, index: number): HTMLElement {
  const { plan } = store.state, t = plan.fixtures?.types[index];
  const opts: [string, string][] = [['', tr('شكل بسيط', 'Simple shape')],
    ...Object.values(plan.models ?? {}).map((m) => [m.id, `${m.name} · ${kb(m.bytes)}`] as [string, string]),
    [UPLOAD, tr('رفع موديل GLB جديد…', 'Upload new GLB model…')]];
  const field = selectField(tr('جسم الكشاف', 'Fixture body'), opts, t?.model ?? '', (v) => {
    if (v === UPLOAD) { (field.querySelector('select') as HTMLSelectElement).value = t?.model ?? ''; uploadModelFor(store, index); return; }
    store.edit((d) => { const bad = useFixtureModel(d, index, v || null); if (bad) toast(bad); });
  });
  return field;
}

function editor(store: Store, index: number, close: () => void, select: (i: number) => void): HTMLElement {
  const { plan } = store.state, tab = plan.fixtures, t = tab?.types[index];
  if (!tab || !t) return h('div', { class: 'hint' }, tr('مفيش أنواع', 'No types'));
  const used = fixtureTypeUsage(plan)[index] ?? 0;
  const set = (patch: Parameters<typeof updateFixtureType>[2]) => runEdit(store, (d) => updateFixtureType(d, index, patch));
  const num = (label: string, value: number, unit: string, min: number, max: number, on: (v: number) => void) => numberField({ label, value: Math.round(value * 1000) / 1000, unit, min, max, onCommit: on });
  const size = (i: 0 | 1 | 2, label: string) => num(label, t.size[i], 'm', 0.001, 5, (v) => { const s: [number, number, number] = [...t.size]; s[i] = v; set({ size: s }); });
  const rot = t.modelRot ?? [0, 0, 0];
  const fix = (i: 0 | 1 | 2) => num(tr(`ظبط الموديل ${'XYZ'[i]}`, `Model fix ${'XYZ'[i]}`), rot[i], '°', -360, 360, (v) => { const r: [number, number, number] = [...rot]; r[i] = v; set({ modelRot: r }); });
  const mounts = [tr('أرضي', 'Floor'), tr('حائط', 'Wall'), tr('سقف', 'Ceiling'), tr('معلق', 'Pendant')];
  const others = tab.types.map((x, i) => [String(i), typeName(x)] as [string, string]).filter(([i]) => Number(i) !== index);
  let moveTo = Number(others[0]?.[0] ?? 0);

  const section = (title: string, ...kids: (Node | false)[]) => h('section', { class: 'fxm__section' }, h('h3', { class: 'small-head' }, title), ...kids.filter((k): k is Node => !!k));
  return h('div', { class: 'fxm__editor' },
    h('p', { class: 'hint' }, used ? tr(`أي تعديل هنا بيتطبق على ${used} كشاف من النوع ده.`, `Changes here apply to the ${used} fixture(s) of this type.`) : tr('النوع ده مش مستخدم لسه.', 'This type is not placed yet.')),
    section(tr('الاسم', 'Name'),
      h('div', { class: 'fxm__grid' }, textField('English', t.name.en ?? '', (v) => set({ name: { ...t.name, en: v } }), 'ltr'), textField('العربية', t.name.ar ?? '', (v) => set({ name: { ...t.name, ar: v } }), 'rtl'))),
    section(tr('الإضاءة', 'Light'),
      iesSelect(store, index),
      h('div', { class: 'fxm__grid' },
        num(tr('الفيض', 'Lumens'), t.lumens, 'lm', 0, 200000, (v) => set({ lumens: v })),
        num(tr('القدرة', 'Watts'), t.watts, 'W', 0, 5000, (v) => set({ watts: v })),
        num(tr('حرارة اللون', 'CCT'), t.cct, 'K', 1000, 20000, (v) => set({ cct: v })),
        !t.ies && !t.omni ? num(tr('زاوية الـ beam', 'Beam angle'), t.beam, '°', 1, 360, (v) => set({ beam: v })) : h('span', {})),
      t.ies ? h('p', { class: 'hint' }, tr('الشكل من ملف الـ IES. تغيير الفيض بيكبّر أو يصغّر الشدة بس.', 'The shape comes from the IES file. Changing the lumens only scales it.')) : false,
      !t.ies ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: t.omni, onchange: (e: Event) => set({ omni: (e.target as HTMLInputElement).checked }) }), tr('بينوّر في كل الاتجاهات (لمبة)', 'Lights all around (bulb)')) : false),
    section(tr('الجسم', 'Body'),
      modelSelect(store, index),
      t.model ? h('div', { class: 'fxm__grid fxm__grid--3' }, fix(0), fix(1), fix(2))
        : h('div', {}, selectField(tr('الشكل', 'Shape'), [['cyl', tr('أسطوانة', 'Cylinder')], ['box', tr('صندوق', 'Box')], ['sphere', tr('كرة', 'Sphere')]], t.shape, (v) => set({ shape: v as FixtureType['shape'] })),
          h('div', { class: 'fxm__grid fxm__grid--3' }, size(0, tr('العرض', 'Width')), size(1, tr('العمق مع الضوء', 'Depth (along light)')), size(2, tr('الطول', 'Length')))),
      t.model ? h('p', { class: 'hint' }, tr('ظبط الموديل بيلف الجسم بس، مش الإضاءة. تقدر تعمله بالعين من 3D بوضع Model only.', 'Model fix turns the body only, never the light. You can also do it by eye in 3D with Model only.')) : false),
    section(tr('القيم الافتراضية لأي كشاف جديد', 'Defaults for new fixtures'),
      h('div', { class: 'fxm__grid fxm__grid--3' },
        selectField(tr('التركيب', 'Mount'), mounts.map((m, i) => [String(i), m] as const), String(t.mount), (v) => set({ mount: Number(v) as Mount })),
        num(t.mount === MOUNT.ceiling ? tr('النزول من السقف', 'Drop below ceiling') : t.mount === MOUNT.pendant ? tr('طول الكابل', 'Cable length') : tr('الارتفاع', 'Height'), t.h, 'm', -2, 100, (v) => set({ h: v })),
        num('Tilt', t.tilt, '°', 0, 180, (v) => set({ tilt: v })))),
    h('div', { class: 'btn-row fxm__actions' },
      h('button', { class: 'btn btn--primary', onclick: () => { close(); fixtureHooks.place(index); } }, tr('حط من النوع ده', 'Place this type')),
      h('button', { class: 'btn', onclick: () => { let i = -1; runEdit(store, (d) => { const r = duplicateFixtureType(d, index); i = r.index ?? -1; return r; }); if (i >= 0) select(i); } }, tr('نسخة', 'Duplicate')),
      tab.types.length > 1 ? h('span', { class: 'fxm__delete' },
        used ? selectField(tr(`انقل الـ ${used} كشاف لـ`, `Move its ${used} fixture(s) to`), others, String(moveTo), (v) => { moveTo = Number(v); }) : h('span', {}),
        h('button', { class: 'btn btn--danger', onclick: () => { if (runEdit(store, (d) => removeFixtureType(d, index, moveTo)).ok) select(Math.max(0, moveTo > index ? moveTo - 1 : moveTo)); } }, tr('مسح النوع', 'Delete type'))) : h('span', {})));
}

function sources(store: Store): HTMLElement {
  const { plan } = store.state, types = plan.fixtures?.types ?? [];
  const ies = Object.values(plan.ies ?? {}), models = Object.values(plan.models ?? {});
  const total = ies.reduce((s, p) => s + iesBytes(p), 0) + models.reduce((s, m) => s + m.data.length, 0);
  const propUses = (id: string) => plan.levels.reduce((s, l) => s + l.props.filter((p) => p.asset === id).length, 0);
  const line = (name: string, meta: string) => h('li', { class: 'fxm__source' }, h('span', {}, name), h('span', { class: 'list-item__meta', dir: 'ltr' }, meta));
  return h('section', { class: 'fxm__section fxm__sources' },
    h('h3', { class: 'small-head' }, `${tr('الملفات المحفوظة في المشروع', 'Files stored in the project')} · ${kb(total)}`),
    h('p', { class: 'hint' }, tr('كل ملف بيتحفظ مرة واحدة مهما كان عدد الأنواع اللي بتستخدمه. اختار من القايمة بدل ما ترفع نفس الملف تاني، والملف اللي محدش بيستخدمه بيتشال لوحده.',
      'Each file is stored once, however many types use it. Pick it from the list instead of uploading it again; a file nothing uses is removed by itself.')),
    h('div', { class: 'fxm__grid' },
      h('div', {}, h('strong', {}, 'IES'), ies.length ? h('ul', { class: 'fxm__list' }, ...ies.map((p) => line(p.name, `${kb(iesBytes(p))} · ${types.filter((t) => t.ies === p.id).length} ${tr('نوع', 'type(s)')}`))) : h('p', { class: 'hint' }, '—')),
      h('div', {}, h('strong', {}, 'GLB'), models.length ? h('ul', { class: 'fxm__list' }, ...models.map((m) => line(m.name, `${kb(m.data.length)} · ${types.filter((t) => t.model === m.id).length} ${tr('نوع', 'type(s)')}${propUses(m.id) ? ` · ${propUses(m.id)} ${tr('نسخة', 'prop(s)')}` : ''}`))) : h('p', { class: 'hint' }, '—'))));
}

/** Opens the library with type `start` selected. */
export function openFixtureManager(store: Store, start = 0): void {
  if (!store.state.plan.fixtures) store.edit((d) => { ensureFixtures(d); }); // a project with no fixtures yet shows the default types: make them real so they can be edited
  let sel = start, shown = -1, body: HTMLElement | null = null, close: (() => void) | null = null;
  const render = () => {
    if (!body) return;
    const { plan } = store.state, types = plan.fixtures?.types ?? DEFAULT_TYPES, usage = fixtureTypeUsage(plan);
    sel = Math.min(Math.max(0, sel), types.length - 1);
    const scroll = sel === shown ? body.querySelector('.fxm__editor-wrap')?.scrollTop ?? 0 : 0; // keep the place while editing one type, top for another
    shown = sel;
    body.replaceChildren(
      h('div', { class: 'fxm__cols' },
        h('nav', { class: 'fxm__types' },
          ...types.map((t, i) => h('button', { class: 'list-item' + (i === sel ? ' is-active' : ''), onclick: () => { sel = i; render(); } },
            h('span', {}, typeName(t)),
            h('span', { class: 'list-item__meta', dir: 'ltr' }, `${usage[i] ?? 0}×${t.ies ? ' · IES' : ''}${t.model ? ' · GLB' : ''}`))),
          h('button', { class: 'btn', onclick: () => { let i = -1; runEdit(store, (d) => { const r = addFixtureType(d, { ...DEFAULT_TYPES[0], size: [...DEFAULT_TYPES[0].size], name: { en: 'New type', ar: 'نوع جديد' } }); i = r.index ?? -1; return r; }); if (i >= 0) { sel = i; render(); } } }, tr('+ نوع جديد', '+ New type'))),
        h('div', { class: 'fxm__editor-wrap' }, editor(store, sel, () => close?.(), (i) => { sel = i; render(); }))),
      sources(store));
    const wrap = body.querySelector('.fxm__editor-wrap');
    if (wrap) wrap.scrollTop = scroll;
  };
  let stop: (() => void) | null = null;
  void openDialog<void>((done, dialog) => {
    dialog.classList.add('modal--wide');
    close = () => done();
    body = h('div', { class: 'fxm' });
    stop = store.subscribe((_s, changed) => { if (changed.has('plan') || changed.has('lang')) render(); });
    render();
    return [h('div', { class: 'fxm__head' }, h('h2', { class: 'subhead' }, tr('مكتبة الكشافات', 'Fixture library')), h('button', { class: 'btn', onclick: () => done() }, tr('إغلاق', 'Close'))), body];
  }, undefined).then(() => { stop?.(); body = null; });
}

/** For the drawer: the types with their counts; a click opens the library at that type. */
export function fixtureDrawerList(store: Store): HTMLElement[] {
  const types = store.state.plan.fixtures?.types ?? DEFAULT_TYPES, usage = fixtureTypeUsage(store.state.plan);
  return [
    h('button', { class: 'btn btn--primary', onclick: () => openFixtureManager(store, 0) }, tr('مكتبة الكشافات', 'Fixture library')),
    h('p', { class: 'hint' }, tr('اضغط على نوع لتعديله.', 'Click a type to edit it.')),
    ...types.map((t, i) => h('button', { class: 'list-item', onclick: () => openFixtureManager(store, i) },
      h('span', {}, typeName(t)), h('span', { class: 'list-item__meta', dir: 'ltr' }, `${usage[i] ?? 0}×${t.ies ? ' IES' : ''}${t.model ? ' GLB' : ''}`))),
  ];
}

/** Row column of a fixture's type, for callers that hold a row. */
export const rowType = (row: readonly number[]) => row[F.t];
