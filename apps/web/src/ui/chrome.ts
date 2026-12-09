/** Top bar, left toolbar and bottom status strip. */
import { drawerHooks } from './panels';
import type { Mode, Store, ToolId } from '../state/store';
import type { SaveState } from '../projects/autosave';
import { t } from '../i18n';
import { UNITS, type Unit } from '../units';
import { h, icon } from './dom';

const LOGO_RATIO = 0.445; // SC brand: logo width : height = 1 : 0.445 (never stretch it)
const LOGO_W = 76;

export interface TopbarActions {
  fit(): void; exportJson(): void; exportGlb(lightMode: 'preview' | 'physical'): void; exportFbx(): void; importJson(file: File): void; importGlb(file: File, reference: boolean): void; importBuilding(file: File): void; importCad(file: File): void; back(): void; save(): void;
}

export function topbar(store: Store, actions: TopbarActions): { el: HTMLElement; sync: () => void; setSave: (s: SaveState) => void } {
  const { theme, lang, name, plan, levelId } = store.state;
  const soon = t('builder.tools.soon');
  const logo = h('img', {
    class: 'logo', alt: 'Short Circuit', width: LOGO_W, height: Math.round(LOGO_W * LOGO_RATIO * 100) / 100,
    src: `https://shortcircuit.company/assets/img/${theme === 'dark' ? 'logo-dark' : 'logo'}.svg`,
  });
  const nameInput = h('input', { class: 'project-name', type: 'text', value: name, 'aria-label': t('builder.top.project'), onchange: (e: Event) => store.set({ name: (e.target as HTMLInputElement).value.trim() || name }) });
  const levelSel = h('select', { class: 'select', 'aria-label': t('builder.top.level'), onchange: (e: Event) => store.set({ levelId: (e.target as HTMLSelectElement).value, selection: [] }) },
    ...plan.levels.map((l) => h('option', { value: l.id, selected: l.id === levelId }, (lang === 'ar' ? l.name.ar || l.name.en : l.name.en || l.name.ar) || l.id)));
  const LIVE_MODES = ['plan', 'view3d', 'walk'] as const;
  const modeBtns = (['plan', 'view3d', 'walk', 'vr'] as const).map((m) => {
    const live = (LIVE_MODES as readonly string[]).includes(m);
    return { m, btn: h('button', { class: 'tab', role: 'tab', disabled: !live, title: live ? undefined : soon, onclick: () => live && store.set({ mode: m as Mode }) }, t(`builder.modes.${m}`)) };
  });
  const modes = h('div', { class: 'modes', role: 'tablist' }, ...modeBtns.map((b) => b.btn));
  const syncModes = () => modeBtns.forEach(({ m, btn }) => { btn.classList.toggle('is-active', m === store.state.mode); btn.setAttribute('aria-selected', String(m === store.state.mode)); });
  syncModes();

  const undoBtn = h('button', { class: 'icon-btn', title: `${t('builder.top.undo')} (Ctrl+Z)`, 'aria-label': t('builder.top.undo'), onclick: () => store.undo() }, icon('undo'));
  const redoBtn = h('button', { class: 'icon-btn', title: `${t('builder.top.redo')} (Ctrl+Shift+Z)`, 'aria-label': t('builder.top.redo'), onclick: () => store.redo() }, icon('redo'));
  const syncHistory = () => { undoBtn.disabled = store.state.undoCount === 0; redoBtn.disabled = store.state.redoCount === 0; syncModes(); };
  syncHistory();
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: (e: Event) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) actions.importJson(f); } });
  const glbInput = (reference: boolean) => h('input', { type: 'file', accept: '.glb,model/gltf-binary', hidden: true, onchange: (e: Event) => { const el = e.target as HTMLInputElement; const f = el.files?.[0]; el.value = ''; if (f) actions.importGlb(f, reference); } });
  const glbModelInput = glbInput(false), glbShellInput = glbInput(true);
  glbModelInput.id = 'hf-glb-model';
  const glbBuildingInput = h('input', { type: 'file', accept: '.glb,model/gltf-binary', hidden: true, onchange: (e: Event) => { const el = e.target as HTMLInputElement; const f = el.files?.[0]; el.value = ''; if (f) actions.importBuilding(f); } });
  const cadInput = h('input', { type: 'file', accept: '.dxf,.dwg', hidden: true, onchange: (e: Event) => { const el = e.target as HTMLInputElement; const f = el.files?.[0]; el.value = ''; if (f) actions.importCad(f); } });
  const menu = h('div', { class: 'menu', hidden: true },
    h('button', { class: 'menu__item', onclick: () => { cadInput.click(); toggle(false); } }, icon('upload'), document.documentElement.lang === 'ar' ? 'استيراد DXF / DWG كخلفية' : 'Import DXF / DWG underlay'),
    h('button', { class: 'menu__item', onclick: () => { actions.exportJson(); toggle(false); } }, icon('download'), t('builder.export.json')),
    h('button', { class: 'menu__item', onclick: () => { fileInput.click(); toggle(false); } }, icon('upload'), t('builder.top.importJson')),
    h('button', { class: 'menu__item', onclick: () => { glbBuildingInput.click(); toggle(false); } }, icon('upload'), t('builder.top.importBuilding')),
    h('button', { class: 'menu__item', onclick: () => { glbModelInput.click(); toggle(false); } }, icon('upload'), t('builder.top.importGlb')),
    h('button', { class: 'menu__item', onclick: () => { glbShellInput.click(); toggle(false); } }, icon('upload'), t('builder.top.importGlbShell')),
    h('button', { class: 'menu__item', onclick: () => { actions.exportGlb('preview'); toggle(false); }, title: document.documentElement.lang === 'ar' ? 'الإضاءة بنفس شدة الأداة، مناسب للمعاينة في أي viewer' : 'Light intensity as in this tool; right for previewing in any viewer' }, icon('download'), t('builder.export.glb'), document.documentElement.lang === 'ar' ? ' (معاينة)' : ' (preview)'),
    h('button', { class: 'menu__item', onclick: () => { actions.exportGlb('physical'); toggle(false); }, title: document.documentElement.lang === 'ar' ? 'شدة الإضاءة الحقيقية بالـ candela، للـ Unity وBlender' : 'Real candela; for Unity and Blender' }, icon('download'), t('builder.export.glb'), document.documentElement.lang === 'ar' ? ' (فيزيائي)' : ' (physical)'),
    h('button', { class: 'menu__item', onclick: () => { actions.exportFbx(); toggle(false); }, title: document.documentElement.lang === 'ar' ? 'محتاج Blender على جهازك مع npm run dev' : 'Needs Blender on this PC with npm run dev' }, icon('download'), t('builder.export.fbx')),
    h('button', { class: 'menu__item', disabled: true, title: soon }, icon('download'), t('builder.export.unity')));
  const exportBtn = h('button', { class: 'btn', 'aria-haspopup': 'menu', onclick: () => toggle(menu.hidden) }, icon('download'), t('builder.top.export'));
  function toggle(open: boolean) { menu.hidden = !open; }
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !(e.target as HTMLElement).closest('.menu-wrap')) toggle(false); });

  const status = h('span', { class: 'save-status', role: 'status' });
  const setSave = (st: SaveState) => { status.dataset.state = st; status.textContent = t(`builder.project.${st}`); };
  setSave('saved');
  const back = h('button', { class: 'btn', onclick: actions.back, title: t('builder.project.back') }, '‹ ', t('builder.project.back'));
  const saveBtn = h('button', { class: 'btn', onclick: actions.save, title: t('builder.project.saveTitle') }, t('builder.project.save'));
  const el = h('header', { class: 'topbar' },
    back, logo, nameInput, status, levelSel, modes,
    h('span', { class: 'spacer' }),
    undoBtn, redoBtn,
    h('button', { class: 'icon-btn', title: t('builder.top.fit') + ' (F)', 'aria-label': t('builder.top.fit'), onclick: actions.fit }, icon('fit')),
    h('button', { class: 'btn', onclick: () => store.set({ lang: lang === 'en' ? 'ar' : 'en' }), 'aria-label': t('common.language'), lang: lang === 'en' ? 'ar' : 'en' }, lang === 'en' ? 'العربية' : 'EN'),
    h('button', { class: 'icon-btn', title: t('builder.top.theme'), 'aria-label': t('builder.top.theme'), onclick: () => store.set({ theme: theme === 'dark' ? 'light' : 'dark' }) }, icon(theme === 'dark' ? 'sun' : 'moon')),
    saveBtn,
    h('div', { class: 'menu-wrap' }, exportBtn, menu, fileInput, glbModelInput, glbShellInput, glbBuildingInput, cadInput),
    h('button', { class: 'btn btn--primary', disabled: true, title: soon }, icon('upload'), t('builder.top.publish')));
  return { el, sync: syncHistory, setSave };
}

const TOOLS: { id: string; key: string; shortcut: string; icon: string }[] = [
  { id: 'select', key: 'select', shortcut: 'V', icon: 'select' },
  { id: 'room', key: 'room', shortcut: 'R', icon: 'room' },
  { id: 'draw', key: 'draw', shortcut: 'P', icon: 'draw' },
  { id: 'cut', key: 'cut', shortcut: 'C', icon: 'cut' },
  { id: 'attach', key: 'attach', shortcut: 'A', icon: 'attach' },
  { id: 'stairs', key: 'stairs', shortcut: 'S', icon: 'stairs' },
  { id: 'door', key: 'door', shortcut: 'D', icon: 'door' },
  { id: 'window', key: 'window', shortcut: 'W', icon: 'window' },
  { id: 'model', key: 'model', shortcut: 'G', icon: 'model' },
  { id: 'fixture', key: 'fixture', shortcut: 'F', icon: 'fixture' },
];

const LIVE_TOOLS = new Set(['select', 'room', 'draw', 'attach', 'cut', 'door', 'window', 'fixture', 'model']);

/** Opens the same GLB picker as the menu (the "Add model" button of the Models tab). */
export const pickModel = (): void => { document.getElementById('hf-glb-model')?.click(); };

export function toolbar(store: Store): { el: HTMLElement; sync: () => void } {
  const buttons = TOOLS.map((tool) => {
    const live = LIVE_TOOLS.has(tool.id);
    const label = `${t(`builder.tools.${tool.key}`)} (${tool.shortcut})`;
    const btn = h('button', { class: 'icon-btn tool', 'aria-label': label, disabled: !live, title: live ? label : `${label} — ${t('builder.tools.soon')}`, onclick: () => {
      if (!live) return;
      if (tool.id !== 'model') { store.set({ tool: tool.id as ToolId }); return; }
      store.set({ tool: 'select' }); // so the new model can be dragged straight away
      drawerHooks.openModels();
    } }, icon(tool.icon));
    return { id: tool.id, btn };
  });
  const sync = () => buttons.forEach(({ id, btn }) => {
    const on = id === store.state.tool && store.state.mode === 'plan';
    btn.classList.toggle('is-active', on); btn.setAttribute('aria-pressed', String(on));
    if (LIVE_TOOLS.has(id)) btn.disabled = store.state.mode !== 'plan';
  });
  sync();
  return { el: h('nav', { class: 'toolbar', 'aria-label': 'Tools' }, ...buttons.map((b) => b.btn)), sync };
}

export interface StatusRefs { el: HTMLElement; cursor: HTMLElement; frame: HTMLElement }

export function statusbar(store: Store): StatusRefs {
  const cursor = h('span', { class: 'status__cursor', dir: 'ltr' });
  const frame = h('span', { class: 'status__frame', dir: 'ltr' });
  const unitSel = h('select', { class: 'select select--small', 'aria-label': t('builder.status.unit'), onchange: (e: Event) => store.set({ unit: (e.target as HTMLSelectElement).value as Unit }) },
    ...UNITS.map((u) => h('option', { value: u, selected: u === store.state.unit }, u)));
  const snap = h('input', { type: 'checkbox', checked: store.state.snap, onchange: (e: Event) => store.set({ snap: (e.target as HTMLInputElement).checked }) });
  const el = h('footer', { class: 'status' }, cursor, h('span', { class: 'spacer' }), frame, h('label', { class: 'status__unit' }, snap, t('builder.toolcard.snap')), h('label', { class: 'status__unit' }, t('builder.status.unit'), unitSel));
  return { el, cursor, frame };
}
