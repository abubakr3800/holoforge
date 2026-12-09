/** Left drawer (levels, rooms, library), right inspector, and the empty-state card. */
import { parseFixtureId } from '@holoforge/plan-kernel';
import { fixtureInspector } from '../tools/fixtureTool';
import { fixtureDrawerList } from './fixtureManager';
import { PRESETS, renameModel, removeModel, addProp, playerConfig, removeProp, updateProp, type Prop, type PropPatch, setExteriorFinish, setFinish, type MaterialPatch, type Surface, type SurfaceMaterial, bbox, detachRoom, removeOpening, updateOpening, type Opening, findLevel, moveVertex, rectOf, removeRoom, roomRing, setAttach, setRoomSize, setWallThickness, signedArea, type Level, type Room } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { getLang, pickName, t } from '../i18n';
import { formatWithUnit } from '../units';
import { h, icon } from './dom';
import { pickModel } from './chrome';
import { runEdit } from './actions';
import { lengthField, numberField, readout, selectField, textField } from './fields';
import { toast } from './toast';
import { shrinkPicture } from '../render/textures';
import { boxOf, deleteSelected, moveSelected, selectAllRooms, selectedRooms } from './selectionTools';

const group = (title: string, ...kids: (Node | false)[]) => h('section', { class: 'group' }, h('h2', { class: 'small-head' }, title), ...kids);

// ---- right panel: inspector --------------------------------------------------------------------

export function renderInspector(host: HTMLElement, store: Store): void {
  const { plan, levelId, selection, unit } = store.state;
  const level = findLevel(plan, levelId);
  host.replaceChildren();
  if (!level) return;
  const room = selection.length === 1 ? level.rooms.find((r) => r.id === selection[0]) : undefined;
  const opening = selection.length === 1 ? level.openings.find((o) => o.id === selection[0]) : undefined;
  const lamp = selection.length === 1 ? parseFixtureId(selection[0]) : null;
  if (lamp !== null) host.append(fixtureInspector(store, lamp));
  else if (opening) host.append(openingGroup(store, level, opening));
  else if (room) host.append(roomGroup(store, level, room));
  else if (selection.length > 1) host.append(multiGroup(store));
  else host.append(
    group(t('builder.inspector.plan'),
      lengthField({ label: t('builder.inspector.wallThickness'), valueM: plan.wallThickness, unit, min: 0.01, max: 2, onCommit: (m) => runEdit(store, (p) => setWallThickness(p, m)) }),
      level.rooms.length > 1 && h('button', { class: 'btn', onclick: () => selectAllRooms(store) }, document.documentElement.lang === 'ar' ? 'تحديد كل الغرف (Ctrl+A)' : 'Select all rooms (Ctrl+A)')),
    levelGroup(store, level),
    group(t('builder.materials.title'), finishRow(store, t('builder.materials.exterior'), plan.exteriorWall ? plan.materials?.[plan.exteriorWall] : undefined, (patch) => runEdit(store, (p) => setExteriorFinish(p, patch)))),
    walkGroup(store),
    h('p', { class: 'hint' }, t('builder.inspector.hint')),
  );
}

/** Several things selected: size of the group, and the actions that apply to all of them. */
function multiGroup(store: Store): HTMLElement {
  const ar = document.documentElement.lang === 'ar', { unit } = store.state;
  const ids = selectedRooms(store), box = boxOf(store, ids);
  return h('div', {},
    group(ar ? `${store.state.selection.length} عنصر متحدد` : `${store.state.selection.length} selected`,
      !!box && readout(`${t('builder.inspector.width')} × ${t('builder.inspector.depth')}`, `${formatWithUnit(box.maxX - box.minX, unit)} × ${formatWithUnit(box.maxZ - box.minZ, unit)}`),
      !!box && readout(ar ? 'المركز' : 'Centre', `${formatWithUnit((box.minX + box.maxX) / 2, unit)} , ${formatWithUnit((box.minZ + box.maxZ) / 2, unit)}`),
      h('p', { class: 'hint' }, ar ? 'اسحب أي غرفة متحددة لتحريك الكل، أو الأسهم (Shift = 1 م)، أو الزر ده لتحديد المسافة.' : 'Drag any selected room to move them all, use the arrow keys (Shift = 1 m), or the button below to type a distance.')),
    h('div', { class: 'btn-row' },
      ids.length > 0 && h('button', { class: 'btn btn--primary', onclick: () => void moveSelected(store) }, ar ? 'تحريك… (M)' : 'Move… (M)'),
      h('button', { class: 'btn', onclick: () => store.set({ selection: [] }) }, t('builder.inspector.plan')),
      h('button', { class: 'btn btn--danger', onclick: () => deleteSelected(store) }, ar ? 'مسح المحدد' : 'Delete selected')));
}

const PRESET_COLOR: Record<string, string> = { wood: '#c8a070', tiles: '#e8e8e8', concrete: '#bdbdbd', brick: '#b5594a', plaster: '#f2ede4', carpet: '#7a8aa0', marble: '#f0f0f0', none: '#cccccc' };

/**
 * One surface's finish: pick a pattern (or a plain colour, or your own picture), a colour tint, the size of one pattern repeat
 * and roughness. `apply(null)` removes the finish. Every change is one undoable edit.
 */
function finishRow(store: Store, label: string, mat: SurfaceMaterial | undefined, apply: (patch: MaterialPatch | null) => void, applyAll?: () => void): HTMLElement {
  const { unit } = store.state;
  const options: [string, string][] = [['', t('builder.materials.default')], ['none', t('builder.materials.none')], ...PRESETS.map((p) => [p, t(`builder.materials.${p}`)] as [string, string]), ['image', t('builder.materials.image')]];
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { apply({ texture: 'image', image: await shrinkPicture(f), color: mat?.color ?? '#ffffff' }); } catch { toast(t('builder.materials.imageFailed'), 'error'); }
  } });
  const kids: (Node | false)[] = [
    selectField(label, options, mat?.texture ?? '', (v) => {
      if (v === '') apply(null);
      else if (v === 'image') file.click();
      else apply({ texture: v, ...(mat ? {} : { color: PRESET_COLOR[v] ?? '#ffffff' }) });
    }),
    file,
  ];
  if (mat) {
    kids.push(
      h('label', { class: 'field' }, h('span', { class: 'field__label' }, t('builder.materials.color')),
        h('input', { type: 'color', class: 'color-input', value: mat.color, onchange: (e: Event) => apply({ color: (e.target as HTMLInputElement).value }) })),
      mat.texture !== 'none' && lengthField({ label: t('builder.materials.size'), valueM: mat.size, unit, min: 0.05, max: 20, onCommit: (m) => apply({ size: m }) }),
      numberField({ label: t('builder.materials.roughness'), value: mat.roughness, unit: '', min: 0, max: 1, onCommit: (v) => apply({ roughness: v }) }),
      mat.texture === 'image' && h('button', { class: 'btn', onclick: () => file.click() }, t('builder.materials.upload')),
      applyAll ? h('button', { class: 'btn', onclick: applyAll }, t('builder.materials.applyAll')) : false,
    );
  }
  return h('div', { class: 'finish' }, ...kids);
}

/** Floor, ceiling and inner walls of the selected room. */
function finishesGroup(store: Store, level: Level, room: Room): HTMLElement {
  const { plan } = store.state;
  const row = (surface: Surface, label: string) => {
    const mat = plan.materials?.[room.finish?.[surface] ?? ''];
    return finishRow(store, label, mat, (patch) => runEdit(store, (p) => setFinish(p, [room.id], surface, patch)),
      () => runEdit(store, (p) => setFinish(p, [room.id, ...level.rooms.filter((r) => r.id !== room.id).map((r) => r.id)], surface, {})));
  };
  return group(t('builder.materials.title'), row('floor', t('builder.materials.floor')), row('ceiling', t('builder.materials.ceiling')), row('wall', t('builder.materials.walls')));
}

/** Walking settings (body size, speeds, jump, gravity). Stored in the plan, so they travel with the environment and the export. */
function walkGroup(store: Store): HTMLElement {
  const { plan, unit } = store.state;
  const cfg = playerConfig(plan);
  const set = (key: keyof typeof cfg, v: number) => store.edit((p) => { p.player = { ...p.player, [key]: v }; });
  return group(t('builder.walk.walking'),
    lengthField({ label: t('builder.walk.eye'), valueM: cfg.eye, unit, min: 0.5, max: 2.5, validate: (m) => (m > cfg.height ? t('builder.walk.eyeAbove') : undefined), onCommit: (m) => set('eye', m) }),
    lengthField({ label: t('builder.walk.body'), valueM: cfg.height, unit, min: 0.8, max: 2.6, validate: (m) => (m < cfg.eye ? t('builder.walk.eyeAbove') : undefined), onCommit: (m) => set('height', m) }),
    lengthField({ label: t('builder.walk.radius'), valueM: cfg.radius, unit, min: 0.1, max: 0.6, onCommit: (m) => set('radius', m) }),
    numberField({ label: t('builder.walk.walkSpeed'), value: cfg.walkSpeed, unit: 'm/s', min: 0.2, max: 6, onCommit: (v) => set('walkSpeed', v) }),
    numberField({ label: t('builder.walk.runSpeed'), value: cfg.runSpeed, unit: 'm/s', min: 0.5, max: 12, onCommit: (v) => set('runSpeed', v) }),
    numberField({ label: t('builder.walk.jumpSpeed'), value: cfg.jumpSpeed, unit: 'm/s', min: 0, max: 10, onCommit: (v) => set('jumpSpeed', v) }),
    numberField({ label: t('builder.walk.gravity'), value: cfg.gravity, unit: 'm/s²', min: 1, max: 30, onCommit: (v) => set('gravity', v) }),
    h('button', { class: 'btn', disabled: plan.player === undefined, onclick: () => store.edit((p) => { delete p.player; }) }, t('builder.walk.reset')));
}

/** Imported GLB models of this level: where each stands, how it is turned and scaled, and whether it is a see-through reference shell. */
function modelsGroup(store: Store, level: Level): HTMLElement {
  const { plan, unit } = store.state;
  const set = (id: string, patch: PropPatch) => runEdit(store, (p) => updateProp(p, id, patch));
  const one = (prop: Prop) => {
    const model = plan.models?.[prop.asset];
    const [sx, sy, sz] = (model?.size ?? [0, 0, 0]).map((v) => formatWithUnit(v * prop.scale, unit));
    const at = (i: 0 | 1 | 2, m: number): [number, number, number] => { const next = [...prop.position] as [number, number, number]; next[i] = m; return next; };
    return h('div', { class: 'prop' },
      textField(prop.name ?? model?.name ?? prop.id, prop.name ?? model?.name ?? '', (v) => set(prop.id, { name: v.trim() }), 'auto'),
      h('p', { class: 'hint' }, `${sx} × ${sy} × ${sz}`),
      lengthField({ label: t('builder.models.x'), valueM: prop.position[0], unit, min: -100000, max: 100000, onCommit: (m) => set(prop.id, { position: at(0, m) }) }),
      lengthField({ label: t('builder.models.z'), valueM: prop.position[2], unit, min: -100000, max: 100000, onCommit: (m) => set(prop.id, { position: at(2, m) }) }),
      lengthField({ label: t('builder.models.elevation'), valueM: prop.position[1], unit, min: -1000, max: 1000, onCommit: (m) => set(prop.id, { position: at(1, m) }) }),
      numberField({ label: t('builder.models.rotation'), value: Math.round((prop.rotationY * 180) / Math.PI * 1000) / 1000, unit: '°', min: -360, max: 360, onCommit: (v) => set(prop.id, { rotationY: (v * Math.PI) / 180 }) }),
      lengthField({ label: document.documentElement.lang === 'ar' ? 'الارتفاع الحقيقي' : 'Real height', valueM: (model?.size[1] ?? 0) * prop.scale, unit, min: 0.01, max: 1000, onCommit: (m) => { if (model && model.size[1] > 0) set(prop.id, { scale: m / model.size[1] }); } }),
      numberField({ label: t('builder.models.scale'), value: prop.scale, unit: '×', min: 0.001, max: 1000, onCommit: (v) => set(prop.id, { scale: v }) }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: prop.reference === true, onchange: (e: Event) => set(prop.id, { reference: (e.target as HTMLInputElement).checked }) }), t('builder.models.reference')),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => runEdit(store, (p) => addProp(p, level.id, prop.asset, { position: [prop.position[0] + 0.5, prop.position[1], prop.position[2] + 0.5], rotationY: prop.rotationY, scale: prop.scale, reference: prop.reference, name: prop.name })) }, t('builder.models.duplicate')),
        h('button', { class: 'btn btn--danger', onclick: () => { runEdit(store, (p) => removeProp(p, prop.id)); toast(t('builder.models.deleted')); } }, t('builder.models.delete'))));
  };
  return group(t('builder.models.title'), h('p', { class: 'hint' }, t('builder.models.hint')), ...level.props.map(one));
}

function levelGroup(store: Store, level: Level): HTMLElement {
  const { unit } = store.state;
  const tallest = Math.max(0, ...level.rooms.map((r) => r.height));
  const edit = (fn: (l: Level) => void) => store.edit((p) => { const l = findLevel(p, level.id); if (l) fn(l); });
  return group(t('builder.inspector.level'),
    textField(t('builder.inspector.nameEn'), level.name.en ?? '', (v) => edit((l) => { l.name.en = v; }), 'ltr'),
    textField(t('builder.inspector.nameAr'), level.name.ar ?? '', (v) => edit((l) => { l.name.ar = v; }), 'rtl'),
    lengthField({
      label: t('builder.inspector.levelHeight'), valueM: level.height, unit, min: 1, max: 30,
      validate: (m) => (tallest > m - level.slab + 1e-9 ? t('builder.inspector.tooTall') : undefined),
      onCommit: (m) => edit((l) => { l.height = m; }),
    }),
    lengthField({
      label: t('builder.inspector.slab'), valueM: level.slab, unit, min: 0, max: Math.max(0, level.height - 0.5),
      validate: (m) => (tallest > level.height - m + 1e-9 ? t('builder.inspector.tooTall') : undefined),
      onCommit: (m) => edit((l) => { l.slab = m; }),
    }));
}

function roomGroup(store: Store, level: Level, room: Room): HTMLElement {
  const { plan, unit } = store.state;
  const ring = roomRing(plan, room) ?? [];
  const box = bbox(ring);
  const perimeter = ring.reduce((s, a, i) => { const b = ring[(i + 1) % ring.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
  const edit = (fn: (r: Room) => void) => store.edit((p) => { const r = findLevel(p, level.id)?.rooms.find((x) => x.id === room.id); if (r) fn(r); });
  return h('div', {},
    group(t('builder.inspector.room'),
      textField(t('builder.inspector.nameEn'), room.name.en ?? '', (v) => edit((r) => { r.name.en = v; }), 'ltr'),
      textField(t('builder.inspector.nameAr'), room.name.ar ?? '', (v) => edit((r) => { r.name.ar = v; }), 'rtl'),
      lengthField({ label: t('builder.inspector.height'), valueM: room.height, unit, min: 0.5, max: level.height - level.slab, onCommit: (m) => edit((r) => { r.height = m; }) })),
    sizeGroup(store, room),
    finishesGroup(store, level, room),
    room.attach ? attachGroup(store, level, room) : false,
    group(t('builder.inspector2.cornersTitle'), ...room.ring.map((vid, i) => cornerRow(store, vid, i, ring[i]))),
    group('',
      readout(t('builder.inspector.area'), `${Math.abs(signedArea(ring)).toFixed(2)} m²`),
      readout(t('builder.inspector.perimeter'), formatWithUnit(perimeter, unit)),
      readout(`${t('builder.inspector.width')} × ${t('builder.inspector.depth')}`, `${formatWithUnit(box.maxX - box.minX, unit)} × ${formatWithUnit(box.maxZ - box.minZ, unit)}`),
      readout(t('builder.inspector.corners'), String(ring.length)),
      readout(t('builder.inspector.id'), room.id)),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => store.set({ selection: [] }) }, t('builder.inspector.plan')),
      h('button', { class: 'btn btn--danger', onclick: () => { runEdit(store, (p) => removeRoom(p, room.id)); toast(t('builder.toast.roomDeleted')); } }, t('builder.inspector2.delete'))));
}

/** A door or window: every dimension and option is editable; a change that would not fit the wall is refused with the reason. */
function openingGroup(store: Store, level: Level, o: Opening): HTMLElement {
  const { unit } = store.state;
  const room = level.rooms.find((r) => r.id === o.room);
  const set = (patch: Parameters<typeof updateOpening>[2]) => runEdit(store, (p) => { const r = updateOpening(p, o.id, patch); return r.ok ? { ok: true, warnings: [] } : r; });
  const len = (label: string, key: 'width' | 'height' | 'sill' | 'offset' | 'leafThickness', min: number, max: number) =>
    lengthField({ label, valueM: o[key], unit, min, max, onCommit: (m) => set({ [key]: m }) });
  const door = o.type === 'door';
  return h('div', {},
    group(t(door ? 'builder.inspector4.door' : 'builder.inspector4.window'),
      selectField(t('builder.inspector4.type'), [['door', t('builder.inspector4.door')], ['window', t('builder.inspector4.window')]], o.type, (v) => set({ type: v as Opening['type'] })),
      len(t('builder.inspector.width'), 'width', 0.2, 20), len(t('builder.inspector4.height'), 'height', 0.2, 10), len(t('builder.toolcard.sill'), 'sill', 0, 10),
      len(t('builder.inspector4.offset'), 'offset', 0, 500),
      door && len(t('builder.inspector4.leaf'), 'leafThickness', 0.01, 0.5),
      door && selectField(t('builder.inspector4.hinge'), [['start', t('builder.inspector4.hingeStart')], ['end', t('builder.inspector4.hingeEnd')]], o.hinge, (v) => set({ hinge: v as Opening['hinge'] })),
      door && selectField(t('builder.inspector4.swing'), [['in', t('builder.inspector4.swingIn')], ['out', t('builder.inspector4.swingOut')]], o.swing, (v) => set({ swing: v as Opening['swing'] })),
      door && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.locked, onchange: (e: Event) => set({ locked: (e.target as HTMLInputElement).checked }) }), t('builder.inspector4.locked'))),
    group('', readout(t('builder.inspector4.onRoom'), room ? pickName(room.name, room.id) : o.room), readout(t('builder.inspector.id'), o.id)),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => store.set({ selection: room ? [room.id] : [] }) }, t('builder.inspector.room')),
      h('button', { class: 'btn btn--danger', onclick: () => { store.edit((p) => { removeOpening(p, o.id); }); toast(t('builder.toast.openingDeleted')); } }, t('builder.inspector4.delete'))));
}

/** How this room is attached to another: side, alignment, offset and gap are all editable; the gap can follow the wall thickness. */
function attachGroup(store: Store, level: Level, room: Room): HTMLElement {
  const a = room.attach!, { unit } = store.state;
  const target = level.rooms.find((r) => r.id === a.room);
  const set = (patch: Partial<typeof a>) => runEdit(store, (p) => setAttach(p, room.id, { room: a.room, ...patch }));
  const follow = h('input', { type: 'checkbox', checked: a.gap === 'wall', onchange: (e: Event) => set({ gap: (e.target as HTMLInputElement).checked ? 'wall' : store.state.plan.wallThickness }) });
  return group(t('builder.inspector3.attach'),
    readout(t('builder.inspector3.attachedTo'), target ? pickName(target.name, target.id) : a.room),
    selectField(t('builder.inspector3.side'), (['left', 'right', 'top', 'bottom'] as const).map((s) => [s, t(`builder.inspector3.${s}`)] as const), a.side, (v) => set({ side: v as typeof a.side })),
    selectField(t('builder.toolcard.align'), [['start', t('builder.toolcard.alignStart')], ['center', t('builder.toolcard.alignCenter')], ['end', t('builder.toolcard.alignEnd')]], a.align, (v) => set({ align: v as typeof a.align })),
    lengthField({ label: t('builder.inspector3.offset'), valueM: a.offset, unit, min: -100, max: 100, onCommit: (m) => set({ offset: m }) }),
    h('label', { class: 'check' }, follow, t('builder.toolcard.followWall')),
    a.gap === 'wall' ? false : lengthField({ label: t('builder.toolcard.gap'), valueM: a.gap, unit, min: 0, max: 20, onCommit: (m) => set({ gap: m }) }),
    h('button', { class: 'btn', onclick: () => runEdit(store, (p) => detachRoom(p, room.id)) }, t('builder.inspector3.detach')));
}

/** Width and depth, shown only for rectangular rooms; resizing keeps the top-left corner fixed. */
function sizeGroup(store: Store, room: Room): HTMLElement {
  const rect = rectOf(store.state.plan, room);
  if (!rect) return h('p', { class: 'hint' }, t('builder.inspector.editsRoomGeometry'));
  const { unit } = store.state;
  const apply = (w: number, d: number) => runEdit(store, (p) => setRoomSize(p, room.id, w, d));
  return group(t('builder.inspector2.size'),
    lengthField({ label: t('builder.inspector.width'), valueM: rect.width, unit, min: 0.1, max: 500, onCommit: (m) => apply(m, rect.depth) }),
    lengthField({ label: t('builder.inspector.depth'), valueM: rect.depth, unit, min: 0.1, max: 500, onCommit: (m) => apply(rect.width, m) }));
}

/** One corner: its X and Z. Moving a corner is refused (with the reason) if the outline would cross itself. */
function cornerRow(store: Store, vertexId: string, index: number, at: readonly [number, number]): HTMLElement {
  const { unit } = store.state;
  const move = (x: number, z: number) => runEdit(store, (p) => moveVertex(p, vertexId, x, z));
  return h('div', { class: 'corner-row' },
    h('span', { class: 'corner-row__n' }, t('builder.inspector2.corner', { n: index + 1 })),
    lengthField({ label: 'X', valueM: at[0], unit, min: -1000, max: 1000, onCommit: (m) => move(m, at[1]) }),
    lengthField({ label: 'Z', valueM: at[1], unit, min: -1000, max: 1000, onCommit: (m) => move(at[0], m) }));
}

// ---- left drawer ---------------------------------------------------------------------------------

export type DrawerTab = 'levels' | 'rooms' | 'models' | 'library';
/** Lets the toolbar's Models button open the tab (set by the app). */
export const drawerHooks = { openModels: (): void => {} };

export function renderDrawer(host: HTMLElement, store: Store, tab: DrawerTab, search: string, setTab: (t: DrawerTab) => void, setSearch: (s: string) => void): void {
  const { plan, levelId, selection } = store.state;
  const level = findLevel(plan, levelId);
  host.replaceChildren(h('div', { class: 'tabs', role: 'tablist' },
    ...(['levels', 'rooms', 'models', 'library'] as DrawerTab[]).map((k) =>
      h('button', { class: 'tab' + (k === tab ? ' is-active' : ''), role: 'tab', 'aria-selected': String(k === tab), onclick: () => setTab(k) }, k === 'models' ? (document.documentElement.lang === 'ar' ? 'الموديلات' : 'Models') : k === 'library' ? (document.documentElement.lang === 'ar' ? 'الكشافات' : 'Fixtures') : t(`builder.drawer.${k}`)))));
  const body = h('div', { class: 'drawer__body' });
  host.append(body);
  if (tab === 'levels') {
    for (const l of plan.levels) {
      body.append(h('button', { class: 'list-item' + (l.id === levelId ? ' is-active' : ''), onclick: () => store.set({ levelId: l.id, selection: [] }) },
        h('span', {}, pickName(l.name, l.id)), h('span', { class: 'list-item__meta', dir: 'ltr' }, formatWithUnit(l.height, store.state.unit))));
    }
    body.append(h('button', { class: 'btn btn--ghost', disabled: true, title: t('builder.tools.soon') }, icon('stairs'), t('builder.drawer.addLevel')));
  } else if (tab === 'rooms') {
    const q = search.trim().toLowerCase();
    const rooms = (level?.rooms ?? []).filter((r) => !q || `${r.name.en ?? ''} ${r.name.ar ?? ''} ${r.id}`.toLowerCase().includes(q));
    body.append(h('input', { class: 'search', type: 'search', placeholder: t('builder.drawer.search'), value: search, oninput: (e: Event) => setSearch((e.target as HTMLInputElement).value) }));
    body.append(h('p', { class: 'hint' }, t('builder.drawer.roomCount', { count: rooms.length })));
    if (rooms.length > 1) body.append(h('button', { class: 'btn btn--ghost', onclick: () => selectAllRooms(store) }, document.documentElement.lang === 'ar' ? 'تحديد الكل' : 'Select all'));
    for (const r of rooms) {
      const ring = roomRing(plan, r) ?? [];
      body.append(h('button', { class: 'list-item' + (selection.includes(r.id) ? ' is-active' : ''), onclick: () => store.set({ selection: [r.id] }) },
        h('span', {}, pickName(r.name, r.id)), h('span', { class: 'list-item__meta', dir: 'ltr' }, `${Math.abs(signedArea(ring)).toFixed(1)} m²`)));
    }
  } else if (tab === 'models') {
    const ar = document.documentElement.lang === 'ar';
    body.append(h('button', { class: 'btn btn--primary', onclick: () => pickModel() }, icon('upload'), ar ? 'إضافة موديل' : 'Add model'));
    for (const m of Object.values(plan.models ?? {})) {
      const copies = plan.levels.flatMap((l) => l.props).filter((p) => p.asset === m.id).length;
      body.append(h('div', { class: 'prop' },
        textField(m.name, m.name, (v) => store.edit((p) => renameModel(p, m.id, v)), 'auto'),
        h('p', { class: 'hint' }, `${(m.bytes / 1024).toFixed(0)} KB · ${copies} ${ar ? 'نسخة' : 'copies'}`),
        h('div', { class: 'row' },
          h('button', { class: 'btn', disabled: !level, onclick: () => { const near = level?.props.find((p) => p.asset === m.id); if (level) runEdit(store, (p) => addProp(p, level.id, m.id, near ? { position: [near.position[0] + 0.5, near.position[1], near.position[2] + 0.5], rotationY: near.rotationY, scale: near.scale } : {})); } }, ar ? 'ضيف نسخة' : 'Place copy'),
          h('button', { class: 'btn btn--danger', onclick: () => store.edit((p) => removeModel(p, m.id)) }, t('builder.models.delete')))));
    }
    if (level && level.props.length > 0) body.append(modelsGroup(store, level));
  } else body.append(...fixtureDrawerList(store)); // the library tab is the fixture library
}

// ---- empty state ---------------------------------------------------------------------------------

export function emptyState(onDemo: () => void): HTMLElement {
  return h('div', { class: 'empty' },
    h('h1', { class: 'headline' }, t('builder.empty.title')),
    h('p', {}, t('builder.empty.body')),
    h('button', { class: 'btn btn--primary', onclick: onDemo }, t('builder.empty.loadDemo')));
}

export const isRtl = (): boolean => getLang() === 'ar';
