/**
 * The lab's controls, rebuilt as a panel in Holoforge's own style: presets, add/spread fixtures, the selected fixture, bulk control,
 * landscape layer, IES, the fixture list, LED strip, sky, materials, dimensions and the lab file.
 *
 * Sliders show their value while you drag and commit one undoable edit when you let go. Which sections are open is remembered
 * between redraws. All text is written in English and Arabic side by side (see labText.ts).
 */
import type { Store } from '../state/store';
import { planToAuraLab } from '../import/auraLab';
import { toast } from '../ui/toast';
import { h } from '../ui/dom';
import { selectField } from '../ui/fields';
import { dimOf, levelBands } from './labDims';
import {
  BLACK, CCT_STEPS, DEFAULT_DOC, DIM_GROUPS, FACES, FIXTURE_TYPES, LEVEL_CHOICES, MATERIALS, MAX_SPOTS, PRESETS, SKIES, WHITE, fixturesOnLevel, isLabLevels, isWall, kelvin, matOf, readDoc, snapToPanel, spotCount, type Fx,
} from './labModel';
import { nameOf, tx } from './labText';
import { parseIES, type IesData } from './ies';
import {
  addOne, applyIes, applyLabJson, clearFixtures, copyFixture, editLab, fitFixture, landscapeLayer, newFixture, removeFixture, runPreset, selectFixture, setDimension, setExposure, setLed, setMaterial, setSky,
  spreadFixtures, updateFixture,
} from './labEdits';

// ---- small remembered state (not part of the project) ------------------------------------------------------------------

const ui = { type: 'grazer', face: 'front', count: 6, level: 'both', material: 'stone', ies: '' };
const openSections = new Set<string>(['presets', 'add', 'fixture']);
const iesLib: Record<string, IesData> = {};
const IES_KEY = 'holoforge.lab.ies';
let iesLoaded = false;

function loadIes(): void {
  if (iesLoaded) return;
  iesLoaded = true;
  try {
    const o = JSON.parse(localStorage.getItem(IES_KEY) ?? '{}') as Record<string, string>;
    for (const k of Object.keys(o)) { try { iesLib[k] = parseIES(o[k], k); iesRaw[k] = o[k]; } catch { /* a bad saved file is skipped */ } }
  } catch { /* no storage */ }
}
const iesRaw: Record<string, string> = {};

// ---- building blocks ---------------------------------------------------------------------------------------------------

const hex6 = (v: string, fallback = '#888888'): string => (/^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback);

function section(id: string, title: string, ...kids: (Node | false)[]): HTMLElement {
  const d = h('details', { class: 'lab-sec', ...(openSections.has(id) ? { open: true } : {}) }, h('summary', {}, title), ...kids);
  d.addEventListener('toggle', () => { if (d.open) openSections.add(id); else openSections.delete(id); });
  return d;
}

function slider(o: { label: string; value: number; min: number; max: number; step: number; unit?: string; onCommit: (v: number) => void }): HTMLElement {
  const dec = o.step < 0.1 ? 2 : o.step < 1 ? 1 : 0, show = (v: number) => `${v.toFixed(dec)}${o.unit ?? ''}`;
  const val = h('b', { dir: 'ltr' }, show(o.value));
  const input = h('input', { type: 'range', min: o.min, max: o.max, step: o.step });
  input.value = String(o.value);
  input.addEventListener('input', () => { val.textContent = show(+input.value); });
  input.addEventListener('change', () => o.onCommit(+input.value));
  return h('label', { class: 'lab-slider' }, h('span', { class: 'field__label' }, o.label), val, input);
}

function colorRow(label: string, value: string, onCommit: (v: string) => void): HTMLElement {
  const input = h('input', { type: 'color', class: 'lab-color', value: hex6(value) });
  input.addEventListener('change', () => onCommit(input.value));
  return h('label', { class: 'lab-row' }, input, h('span', { class: 'field__label' }, label));
}

const btn = (text: string, onclick: () => void, cls = 'btn', title?: string): HTMLButtonElement => h('button', { class: cls, onclick, title }, text);
const row = (...kids: (Node | false)[]): HTMLElement => h('div', { class: 'btn-row lab-chips' }, ...kids);
const note = (text: string): HTMLElement => h('p', { class: 'hint' }, text);
const typeName = (k: string): string => (FIXTURE_TYPES[k] ? nameOf(FIXTURE_TYPES[k]) : k);

function download(name: string, text: string): void {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- the panel ---------------------------------------------------------------------------------------------------------

export function renderLabPanel(store: Store): HTMLElement {
  loadIes();
  const { plan, fxSel, levelId } = store.state;
  const lighting = plan.lighting;
  const host = h('div', { class: 'lab' });
  if (!lighting) {
    host.append(note(tx('This environment has no Aura lighting scene. Import an Aura lab project (.json) to use these controls.', 'البيئة دي مفيهاش مشهد إضاءة أورا. استورد ملف مشروع من مختبر أورا (.json) عشان تستخدم التحكمات دي.')));
    return host;
  }
  const redraw = (): void => host.replaceWith(renderLabPanel(store));
  const doc = readDoc(lighting.raw);
  const all = doc.fx;
  const sel = fxSel ? all.find((f) => f.uid === fxSel) : undefined;
  const target: readonly string[] | null = sel?.uid ? [sel.uid] : null;
  const targets = (): Fx[] => (sel ? [sel] : all);
  const g0: Partial<Fx> = targets()[0] ?? {};

  // level header: which floor the plan is showing and what is on it
  const level = plan.levels.find((l) => l.id === levelId);
  const bands = levelBands(doc.dim), idx = plan.levels.findIndex((l) => l.id === levelId), band = isLabLevels(plan) ? bands[idx] : undefined;
  host.append(h('div', { class: 'lab-head' },
    h('strong', {}, tx('Aura lighting lab', 'مختبر إضاءة أورا')),
    h('span', { class: 'hint', dir: 'ltr' }, `${level ? (tx(level.name.en ?? level.id, level.name.ar ?? level.name.en ?? level.id)) : ''}${band ? ` · ${band.y0.toFixed(1)}–${band.y1.toFixed(1)} m` : ''} · ${fixturesOnLevel(plan, levelId).length}/${all.length} ${tx('lights on this level', 'كشاف على الدور')}`)));

  // presets
  host.append(section('presets', tx('Presets', 'المشاهد الجاهزة (Presets)'),
    note(tx('A preset resets sky, LED, materials and lights to the lab start, then adds its own lights. Your building dimensions are kept. Undo works.', 'المشهد بيرجّع السماء والـ LED والخامات والكشافات لبداية المختبر ثم يضيف كشافاته. أبعاد المبنى بتفضل زي ما هي. التراجع شغّال.')),
    row(...PRESETS.map((p) => btn(nameOf(p), () => runPreset(store, p.id), 'btn lab-chip')))));

  // add fixtures
  host.append(section('add', tx('Add fixtures', 'إضافة كشافات'),
    selectField(tx('Type', 'النوع'), Object.keys(FIXTURE_TYPES).map((k) => [k, typeName(k)] as const), ui.type, (v) => { ui.type = v; }),
    selectField(tx('Where', 'المكان'), Object.keys(FACES).map((k) => [k, nameOf(FACES[k])] as const), ui.face, (v) => { ui.face = v; }),
    selectField(tx('Floor (wall fixtures)', 'الدور (للكشافات الحائطية)'), LEVEL_CHOICES.map((c) => [c.id, nameOf(c)] as const), ui.level, (v) => { ui.level = v; }),
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, tx('Count to spread', 'العدد للتوزيع')),
      (() => { const i = h('input', { type: 'number', min: 1, max: 16, value: ui.count, class: 'lab-num' }); i.addEventListener('change', () => { ui.count = Math.min(16, Math.max(1, Math.round(+i.value || 1))); i.value = String(ui.count); }); return i; })()),
    row(btn(tx('⚫ Black body', '⚫ جسم أسود'), () => { newFixture.body = BLACK; redraw(); }, newFixture.body === BLACK ? 'btn is-on' : 'btn'),
      btn(tx('⚪ White body', '⚪ جسم أبيض'), () => { newFixture.body = WHITE; redraw(); }, newFixture.body === WHITE ? 'btn is-on' : 'btn')),
    row(btn(tx('Add one', 'إضافة واحد'), () => addOne(store, ui.type, ui.face, ui.level), 'btn btn--primary'),
      btn(tx('Spread on face', 'توزيع على الواجهة'), () => spreadFixtures(store, ui.type, ui.face, ui.count, ui.level), 'btn btn--primary'),
      btn(tx('Clear all', 'مسح الكل'), () => clearFixtures(store), 'btn btn--danger')),
    note(tx(`Wall fixtures mount on the stone panels only (not the glass). Limit ${MAX_SPOTS} light sources (now ${spotCount(doc)}); above 24 can be heavy on phones and headsets. Up & Down counts as two. Spike and bollard go in the garden or around the palms.`, `الكشافات الحائطية بتتركب على بلاطات الحجر بس (مش الزجاج). الحد الأقصى ${MAX_SPOTS} مصدر ضوء (الآن ${spotCount(doc)}). Up/Down = مصدرين. Spike/Bollard بيتحطوا في الحديقة أو حول النخيل.`))));

  // selected fixture
  host.append(section('fixture', tx('Selected fixture', 'الكشاف المحدد'), sel?.uid ? fixtureEditor(store, sel, sel.uid) : note(tx('Click a fixture dot in the 2D plan, or pick one from the list below. Drag it in the plan to move it.', 'اضغط على نقطة كشاف في المخطط ثنائي الأبعاد أو اخترها من القائمة تحت. اسحبها في المخطط لتحريكها.'))));

  // bulk control
  host.append(section('bulk', sel ? tx(`Control: fixture ${sel.uid}`, `تحكم: الكشاف ${sel.uid}`) : tx('Bulk control (all fixtures)', 'تحكم جماعي (كل الكشافات)'),
    note(sel ? tx('Changes apply to the selected fixture only.', 'التغييرات على الكشاف المحدد بس.') : tx('Changes apply to all fixtures, and the LED strip follows the colour temperature.', 'التغييرات على كل الكشافات، والـ LED Strip بيتبع درجة حرارة اللون.')),
    row(btn(tx('⚫ Black body', '⚫ جسم أسود'), () => editLab(store, (d) => { for (const f of d.fx) if (!sel || f.uid === sel.uid) f.hc = BLACK; })),
      btn(tx('⚪ White body', '⚪ جسم أبيض'), () => editLab(store, (d) => { for (const f of d.fx) if (!sel || f.uid === sel.uid) f.hc = WHITE; })),
      btn(tx('On / off', 'تشغيل/إطفاء'), () => editLab(store, (d) => { const l = d.fx.filter((f) => !sel || f.uid === sel.uid), v = l.some((f) => f.on) ? 0 : 1; l.forEach((f) => { f.on = v; }); }))),
    cctControls(store, g0.cct || 3000, target, !sel),
    slider({ label: tx('Power (intensity)', 'الباور (شدة الإضاءة)'), value: g0.i ?? 3, min: 0, max: 40, step: 0.1, onCommit: (v) => editLab(store, (d) => { for (const f of d.fx) if (!sel || f.uid === sel.uid) f.i = v; }) }),
    slider({ label: tx('Beam angle', 'زاوية الشعاع'), value: g0.a || 25, min: 5, max: 85, step: 1, unit: '°', onCommit: (v) => editLab(store, (d) => { for (const f of d.fx) if (!sel || f.uid === sel.uid) f.a = v; }) }),
    slider({ label: tx('Beam edge softness', 'نعومة حافة الشعاع'), value: g0.p ?? 0.7, min: 0, max: 1, step: 0.05, onCommit: (v) => editLab(store, (d) => { for (const f of d.fx) if (!sel || f.uid === sel.uid) f.p = v; }) }),
    slider({ label: tx('Light range', 'مدى الضوء'), value: g0.d || (g0.k ? FIXTURE_TYPES[g0.k]?.d ?? 20 : 20), min: 3, max: 80, step: 1, unit: ' m', onCommit: (v) => editLab(store, (d) => { for (const f of d.fx) if (!sel || f.uid === sel.uid) f.d = v; }) })));

  // landscape layer
  const land = all.filter((f) => f.layer === 'land');
  host.append(section('land', tx('Landscape layer', 'طبقة اللاندسكيب'),
    row(btn(land.length ? tx('↻ Rebuild layer', '↻ إعادة بناء الطبقة') : tx('➕ Add landscape layer', '➕ إضافة طبقة اللاندسكيب'), () => landscapeLayer(store, 'build'), 'btn btn--primary'),
      land.length > 0 && btn(tx('🗑 Remove layer', '🗑 إزالة الطبقة'), () => landscapeLayer(store, 'remove')),
      land.length > 0 && btn(land.some((f) => f.on) ? tx('Turn layer off', 'إطفاء الطبقة') : tx('Turn layer on', 'تشغيل الطبقة'), () => landscapeLayer(store, 'toggle'))),
    note(tx('A separate layer on top of any scene: ground uplights on the front, spikes at the palms and in the garden, and bollards. Each light can still be selected and changed alone.', 'طبقة منفصلة فوق أي مشهد: Uplight أرضي للواجهة + Spikes للنخيل والجنينة + Bollards. كل كشاف فيها ينفع تحدده وتغيّره لوحده.'))));

  // IES
  host.append(section('ies', tx('IES light distribution', 'IES — منحنى توزيع الإضاءة'), iesControls(store, target, redraw)));

  // all fixtures
  host.append(section('list', `${tx('All fixtures', 'كل الكشافات')} (${all.length})`,
    all.length === 0 ? note(tx('No fixtures yet.', 'مفيش كشافات')) : h('div', { class: 'lab-list' }, ...all.map((f) => h('div', { class: 'lab-item' + (f.uid === fxSel ? ' is-active' : '') },
      h('span', { class: 'lab-swatch', style: `background:${hex6(f.hc)}` }),
      h('button', { class: 'lab-item__name', onclick: () => selectFixture(store, f.uid ?? null, true) }, `${typeName(f.k)} ${f.uid ?? ''}`),
      h('button', { class: 'icon-btn', title: tx('On / off', 'تشغيل/إطفاء'), onclick: () => f.uid && updateFixture(store, f.uid, (x) => { x.on = x.on ? 0 : 1; }) }, f.on ? '💡' : '⚫'),
      h('button', { class: 'icon-btn', title: tx('Delete', 'حذف'), onclick: () => f.uid && removeFixture(store, f.uid) }, '✕'))))));

  // LED strip
  host.append(section('led', tx('LED strip (under the panels)', 'LED Strip (تحت الألواح)'),
    row(btn(doc.led.on ? tx('On', 'مفعّل') : tx('Off', 'مطفأ'), () => setLed(store, { on: doc.led.on ? 0 : 1 }), doc.led.on ? 'btn is-on' : 'btn')),
    colorRow(tx('Colour', 'اللون'), doc.led.c, (c) => setLed(store, { c })),
    slider({ label: tx('Brightness', 'السطوع'), value: doc.led.i, min: 0, max: 10, step: 0.1, onCommit: (i) => setLed(store, { i }) }),
    row(...CCT_STEPS.map((k) => btn(`${k}K`, () => setLed(store, { c: kelvin(k) }))))));

  // sky and exposure
  host.append(section('sky', tx('Sky and exposure', 'السماء والإضاءة العامة'),
    row(...SKIES.map((s) => btn(nameOf(s), () => setSky(store, s.id), doc.sky === s.id ? 'btn is-on' : 'btn'))),
    slider({ label: tx('Exposure', 'الإضاءة العامة (Exposure)'), value: doc.ex, min: 0.3, max: 3, step: 0.05, onCommit: (v) => setExposure(store, v) })));

  // materials
  const mk = ui.material, m = matOf(doc, mk);
  host.append(section('mat', tx('Materials', 'الخامات (Materials)'),
    selectField(tx('Material', 'الخامة'), MATERIALS.map((x) => [x.key, nameOf(x)] as const), mk, (v) => { ui.material = v; redraw(); }),
    colorRow(tx('Colour', 'اللون'), m.c, (c) => setMaterial(store, mk, { c })),
    slider({ label: tx('Roughness', 'خشونة'), value: m.r, min: 0, max: 1, step: 0.01, onCommit: (r) => setMaterial(store, mk, { r }) }),
    slider({ label: tx('Metalness', 'معدنية'), value: m.m, min: 0, max: 1, step: 0.01, onCommit: (v) => setMaterial(store, mk, { m: v }) }),
    m.ei > 0 && colorRow(tx('Glow colour', 'لون التوهج'), m.e, (e) => setMaterial(store, mk, { e })),
    m.ei > 0 && slider({ label: tx('Glow strength', 'قوة التوهج'), value: m.ei, min: 0, max: 6, step: 0.05, onCommit: (ei) => setMaterial(store, mk, { ei }) }),
    row(btn(tx('↺ Original look', '↺ الشكل الأصلي'), () => setMaterial(store, mk, { ...(DEFAULT_DOC.mat as Record<string, typeof m>)[mk] })),
      m.ei === 0 && btn(tx('Add glow', 'إضافة توهج'), () => setMaterial(store, mk, { ei: 1, e: '#ffe2b0' }))),
    note(tx('Texture upload is not in Holoforge yet.', 'رفع التكستشر لسه مش موجود في Holoforge.'))));

  // dimensions
  host.append(section('dim', tx('Dimensions', 'الأبعاد'),
    note(tx('Ground and upper floor heights also change the heights of the three levels.', 'ارتفاع الدور الأرضي والأدوار العلوية بيغيّر ارتفاع الثلاث أدوار كمان.')),
    ...DIM_GROUPS.flatMap((g) => [h('h3', { class: 'lab-sub' }, nameOf(g)), ...g.items.map((it) => slider({ label: nameOf(it), value: dimOf(lighting.raw)[it.key], min: it.min, max: it.max, step: it.step, onCommit: (v) => setDimension(store, it.key, v) }))])));

  // lab file
  const area = h('textarea', { class: 'lab-json', dir: 'ltr', 'aria-label': 'JSON', spellcheck: 'false' });
  host.append(section('file', tx('Lab file (JSON)', 'ملف المختبر (JSON)'),
    note(tx('The same file the old lab reads and writes. Import in the top bar also accepts it.', 'نفس الملف اللي المختبر القديم بيقراه ويكتبه. زر الاستيراد في الشريط العلوي بيقبله كمان.')),
    row(btn(tx('Download lab file', 'تنزيل ملف المختبر'), () => { const raw = planToAuraLab(store.state.plan); if (raw) download('aura-lab-project.json', JSON.stringify(raw, null, 2)); }),
      btn(tx('Show in box', 'عرض في الصندوق'), () => { const raw = planToAuraLab(store.state.plan); if (raw) area.value = JSON.stringify(raw); }),
      btn(tx('Apply box', 'تطبيق'), () => { if (!applyLabJson(store, area.value)) toast(tx('Not a valid Aura lab file', 'ملف غير صالح'), 'error'); }, 'btn btn--primary')),
    area));
  return host;
}

// ---- parts -------------------------------------------------------------------------------------------------------------------

function cctControls(store: Store, cct: number, target: readonly string[] | null, ledFollows: boolean): HTMLElement {
  const set = (v: number) => editLab(store, (d) => {
    for (const f of d.fx) if (!target || (f.uid && target.includes(f.uid))) { f.cct = v; f.col = kelvin(v); }
    if (ledFollows) d.led.c = kelvin(v);
  });
  return h('div', {}, slider({ label: tx('CCT (colour temperature)', 'CCT — درجة حرارة اللون'), value: cct, min: 1800, max: 8000, step: 50, unit: 'K', onCommit: set }), row(...CCT_STEPS.map((k) => btn(`${k}K`, () => set(k)))));
}

function fixtureEditor(store: Store, f: Fx, uid: string): HTMLElement {
  const set = (fn: (x: Fx) => void) => updateFixture(store, uid, (x) => fn(x));
  const pos = (key: 'x' | 'y' | 'z' | 'tx' | 'ty' | 'tz', label: string, min: number, max: number) => slider({ label, value: f[key], min, max, step: 0.05, onCommit: (v) => set((x) => { x[key] = v; }) });
  const wallKind = isWall(f.k);
  return h('div', {},
    h('p', { class: 'hint' }, `${typeName(f.k)} ${uid}${f.ies ? ` · IES: ${f.ies}` : ''}${f.layer === 'land' ? ` · ${tx('landscape', 'لاندسكيب')}` : ''}`),
    pos('x', tx('Position X', 'موضع X'), -60, 60), pos('y', tx('Position Y (height)', 'موضع Y (ارتفاع)'), 0, 20), pos('z', tx('Position Z', 'موضع Z'), -60, 60),
    pos('tx', tx('Aim X', 'هدف X'), -60, 60), pos('ty', tx('Aim Y', 'هدف Y'), 0, 20), pos('tz', tx('Aim Z', 'هدف Z'), -60, 60),
    slider({ label: tx('Power', 'الباور'), value: f.i, min: 0, max: 40, step: 0.1, onCommit: (v) => set((x) => { x.i = v; }) }),
    slider({ label: tx('Beam angle', 'زاوية الشعاع'), value: f.a, min: 5, max: 80, step: 1, unit: '°', onCommit: (v) => set((x) => { x.a = v; }) }),
    slider({ label: tx('Edge softness', 'نعومة الحافة'), value: f.p, min: 0, max: 1, step: 0.05, onCommit: (v) => set((x) => { x.p = v; }) }),
    f.k === 'strip' && slider({ label: tx('Strip length (m)', 'طول الشريط (م)'), value: f.len, min: 0.5, max: 8, step: 0.1, onCommit: (v) => set((x) => { x.len = v; }) }),
    (f.k === 'wup' || f.k === 'wdown' || f.k === 'updown') && selectField(tx('Body shape', 'شكل الجسم'), [['cyl', tx('Cylinder', 'اسطواني')], ['half', tx('Half round', 'نصف دائري')]], f.shape, (v) => set((x) => { x.shape = v; })),
    !!f.face && wallKind && h('label', { class: 'check' }, (() => { const c = h('input', { type: 'checkbox', checked: !!f.fit }); c.addEventListener('change', () => updateFixture(store, uid, (x, d) => { x.fit = c.checked ? 1 : 0; if (c.checked) snapToPanel(d, x); })); return c; })(), tx('Keep fitted to the panel (centre + beam follow the panel after a move)', 'ثبّت على اللوح: سنتر + الشعاع بيتظبط على عرض اللوح بعد التحريك')),
    !!f.face && wallKind && row(btn(tx('🎯 Centre and fit to panel', '🎯 وسّط وظبط على اللوح'), () => fitFixture(store, uid), 'btn btn--primary')),
    row(btn(tx('⚫ Black', '⚫ أسود'), () => set((x) => { x.hc = BLACK; })), btn(tx('⚪ White', '⚪ أبيض'), () => set((x) => { x.hc = WHITE; })),
      (() => { const i = h('input', { type: 'color', class: 'lab-color', value: hex6(f.hc, BLACK) }); i.addEventListener('change', () => set((x) => { x.hc = i.value; })); return i; })()),
    cctControls(store, f.cct || 3000, [uid], false),
    colorRow(tx('Custom light colour', 'لون ضوء مخصص'), f.col, (c) => set((x) => { x.col = c; x.cct = 0; })),
    slider({ label: tx('Light range', 'مدى الضوء'), value: f.d ?? FIXTURE_TYPES[f.k]?.d ?? 20, min: 3, max: 80, step: 1, unit: ' m', onCommit: (v) => set((x) => { x.d = v; }) }),
    row(btn(f.on ? tx('Turn off', 'إطفاء') : tx('Turn on', 'تشغيل'), () => set((x) => { x.on = x.on ? 0 : 1; })),
      !!f.face && f.k !== 'spike' && f.k !== 'bollard' && btn(tx('◀ Copy to previous panel', '◀ كوبي للوح السابق'), () => copyFixture(store, uid, -1)),
      !!f.face && f.k !== 'spike' && f.k !== 'bollard' && btn(tx('Copy to next panel ▶', 'كوبي للوح التالي ▶'), () => copyFixture(store, uid, 1)),
      btn(tx('Delete', 'حذف'), () => removeFixture(store, uid), 'btn btn--danger'),
      btn(tx('Deselect', 'إلغاء التحديد'), () => selectFixture(store, null))));
}

function plotIES(c: HTMLCanvasElement, d: IesData): void {
  const g = c.getContext('2d');
  if (!g) return;
  const w = c.width, cx = w / 2, cy = 16, r = w / 2 - 14;
  g.clearRect(0, 0, w, c.height);
  g.strokeStyle = '#888'; g.lineWidth = 1;
  for (const q of [0.25, 0.5, 0.75, 1]) { g.beginPath(); g.arc(cx, cy, r * q, 0, Math.PI); g.stroke(); }
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy + r); g.stroke();
  const pt = (th: number, n: number): [number, number] => [cx + Math.sin((th * Math.PI) / 180) * r * n, cy + Math.cos((th * Math.PI) / 180) * r * n];
  g.strokeStyle = '#eb1b26'; g.lineWidth = 2;
  for (const sg of [1, -1]) { g.beginPath(); d.th.forEach((th, j) => { const q = pt(th * sg, d.n[j]); if (j) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.stroke(); }
  g.strokeStyle = '#3a8bff'; g.setLineDash([4, 3]);
  for (const sg of [1, -1]) {
    g.beginPath();
    for (let th = 0; th <= 90; th += 2) {
      const ci = Math.cos((th * Math.PI) / 180), co = Math.cos((d.a * Math.PI) / 180), cn = Math.cos((d.a * (1 - d.p) * Math.PI) / 180);
      let q = (ci - co) / (cn - co || 1e-6); q = Math.max(0, Math.min(1, q)); q = q * q * (3 - 2 * q);
      const z = pt(th * sg, q);
      if (th) g.lineTo(z[0], z[1]); else g.moveTo(z[0], z[1]);
    }
    g.stroke();
  }
  g.setLineDash([]);
}

function iesControls(store: Store, target: readonly string[] | null, redraw: () => void): HTMLElement {
  const file = h('input', { type: 'file', accept: '.ies,.IES,text/plain', multiple: true });
  file.addEventListener('change', async () => {
    for (const fl of Array.from(file.files ?? [])) {
      try { const text = await fl.text(); iesLib[fl.name] = parseIES(text, fl.name); iesRaw[fl.name] = text; ui.ies = fl.name; } catch { toast(tx(`${fl.name} is not a valid IES file`, `الملف ${fl.name} مش IES صالح`), 'error'); }
    }
    try { localStorage.setItem(IES_KEY, JSON.stringify(iesRaw)); } catch { /* storage full or off */ }
    redraw();
  });
  const keys = Object.keys(iesLib);
  const kids: (Node | false)[] = [
    h('label', { class: 'field' }, h('span', { class: 'field__label' }, tx('Upload IES file', 'رفع ملف IES')), file),
    note(tx('An IES file becomes a beam angle and edge softness matching its 50 % and 10 % points (red = original curve, blue = applied cone). Complex curves such as batwing are only approximated.', 'الـ IES بيتحوّل لزاوية شعاع ونعومة حافة مطابقة لنقطتي 50% و10% من المنحنى (الأحمر = المنحنى الأصلي، الأزرق = المخروط المطبّق). المنحنيات المعقدة زي Batwing بتتقرّب بس.')),
  ];
  if (keys.length) {
    if (!keys.includes(ui.ies)) ui.ies = keys[0];
    const d = iesLib[ui.ies];
    const canvas = h('canvas', { width: 240, height: 170, class: 'lab-ies' });
    plotIES(canvas, d);
    const info = h('p', { class: 'hint', dir: 'ltr' }, `Peak ${Math.round(d.pk)} cd · Beam(50%) ${(d.t50 * 2).toFixed(0)}° · Field(10%) ${(d.t10 * 2).toFixed(0)}° → ${d.a}° / ${d.p}`);
    const select = selectField(tx('File', 'الملف'), keys.map((k) => [k, k] as const), ui.ies, (v) => { ui.ies = v; plotIES(canvas, iesLib[v]); info.textContent = `Peak ${Math.round(iesLib[v].pk)} cd · Beam(50%) ${(iesLib[v].t50 * 2).toFixed(0)}° · Field(10%) ${(iesLib[v].t10 * 2).toFixed(0)}° → ${iesLib[v].a}° / ${iesLib[v].p}`; });
    kids.push(select, canvas, info,
      row(btn(target ? tx('Apply to selected fixture', 'تطبيق على الكشاف المحدد') : tx('Apply to all fixtures', 'تطبيق على كل الكشافات'), () => applyIes(store, target, iesLib[ui.ies]), 'btn btn--primary'),
        btn(tx('Remove IES', 'إزالة IES'), () => applyIes(store, target, null))));
  }
  return h('div', {}, ...kids);
}
