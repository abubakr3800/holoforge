/**
 * Every change the lab controls make goes through here: one undoable `store.edit` that changes the lab file (`plan.lighting.raw`)
 * and then re-syncs what is derived from it (sky, exposure, the light list for 3D, and the heights of the three levels).
 */
import type { Plan } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { isAuraLab } from '../import/auraLab';
import { toast } from '../ui/toast';
import { levelBands, dimOf, bandIndex } from './labDims';
import {
  BLACK, MAX_SPOTS, SKY_EXPOSURE, addFixture, addLandscape, applyPreset, copyToNextPanel, distribute, docOf, ensureUids, fixturesOf, isLabLevels,
  matOf, moveFixture, removeFixtures, snapToPanel, syncLighting, type Fx, type LabDoc, type LedState, type MatState,
} from './labModel';
import type { IesData } from './ies';
import { tx } from './labText';

/** Colour given to the body of newly added fixtures (the lab's "new fixture body" choice). */
export const newFixture = { body: BLACK };

/** One undoable change to the lab file. `fn` receives the file as a draft; the plan is re-synced afterwards. */
export function editLab(store: Store, fn: (doc: LabDoc, plan: Plan) => void): void {
  store.edit((draft) => {
    if (!draft.lighting) return;
    ensureUids(draft);
    fn(docOf(draft.lighting.raw), draft);
    syncLighting(draft);
  });
}

const limitToast = (): void => toast(tx(`Light limit reached (${MAX_SPOTS} sources)`, `الحد الأقصى ${MAX_SPOTS} مصدر ضوء`), 'warn');

/** Selects a fixture (null clears). `goToLevel` also switches the plan to the floor the fixture is on. */
export function selectFixture(store: Store, uid: string | null, goToLevel = false): void {
  const { plan } = store.state;
  const f = uid ? fixturesOf(plan).find((x) => x.uid === uid) : undefined;
  let levelId = store.state.levelId;
  if (f && goToLevel && isLabLevels(plan) && plan.lighting) levelId = plan.levels[bandIndex(levelBands(dimOf(plan.lighting.raw)), f.y)]?.id ?? levelId;
  store.set({ fxSel: f ? uid : null, panel: f ? 'lab' : store.state.panel, levelId, ...(levelId !== store.state.levelId ? { selection: [] } : {}) });
}

export function setDimension(store: Store, key: string, value: number): void { editLab(store, (d) => { d.dim[key] = value; }); }
export function setMaterial(store: Store, key: string, patch: Partial<MatState>): void { editLab(store, (d) => { d.mat[key] = { ...matOf(d, key), ...patch }; }); }
export function setLed(store: Store, patch: Partial<LedState>): void { editLab(store, (d) => { Object.assign(d.led, patch); }); }
export function setSky(store: Store, name: string): void { editLab(store, (d) => { d.sky = name; d.ex = SKY_EXPOSURE[name] ?? 1; }); }
export function setExposure(store: Store, v: number): void { editLab(store, (d) => { d.ex = v; }); }
export function runPreset(store: Store, id: string): void { editLab(store, (d) => { applyPreset(d, id, newFixture.body); }); store.set({ fxSel: null }); }

export function addOne(store: Store, k: string, face: string, level: string): void {
  let made: Fx | null = null;
  editLab(store, (d) => { made = addFixture(d, k, face, 0.5, { level: level === 'both' ? 'hi' : level }, newFixture.body); });
  if (made) selectFixture(store, (made as Fx).uid ?? null, true); else limitToast();
}
export function spreadFixtures(store: Store, k: string, face: string, n: number, level: string): void {
  let added = 0;
  editLab(store, (d) => { added = distribute(d, k, face, n, { level }, newFixture.body); });
  if (added < n * (level === 'both' ? 2 : 1)) limitToast();
}
export function clearFixtures(store: Store): void { editLab(store, (d) => { d.fx = []; }); store.set({ fxSel: null }); }
export function landscapeLayer(store: Store, action: 'build' | 'remove' | 'toggle'): void {
  editLab(store, (d) => {
    if (action === 'build') addLandscape(d, newFixture.body);
    else if (action === 'remove') d.fx = d.fx.filter((f) => f.layer !== 'land');
    else { const land = d.fx.filter((f) => f.layer === 'land'), v = land.some((f) => f.on) ? 0 : 1; land.forEach((f) => { f.on = v; }); }
  });
}

/** Changes one fixture. */
export function updateFixture(store: Store, uid: string, fn: (f: Fx, d: LabDoc) => void): void {
  editLab(store, (d) => { const f = d.fx.find((x) => x.uid === uid); if (f) fn(f, d); });
}
/** Changes the given fixtures, or every fixture when `uids` is null (the lab's "selected or all" bulk control). */
export function updateMany(store: Store, uids: readonly string[] | null, fn: (f: Fx) => void): void {
  editLab(store, (d) => { for (const f of d.fx) if (!uids || (f.uid && uids.includes(f.uid))) fn(f); });
}
export function removeFixture(store: Store, uid: string): void { editLab(store, (d) => { removeFixtures(d, [uid]); }); }
export function fitFixture(store: Store, uid: string): void { updateFixture(store, uid, (f, d) => { snapToPanel(d, f); }); }
export function copyFixture(store: Store, uid: string, dir: -1 | 1): void {
  let made: Fx | null | undefined;
  editLab(store, (d) => { const f = d.fx.find((x) => x.uid === uid); made = f ? copyToNextPanel(d, f, dir) : null; });
  if (made) selectFixture(store, (made as Fx).uid ?? null);
  else toast(tx('No other panel in that direction', 'مفيش لوح تاني في الاتجاه ده'), 'warn');
}
/** A fixture dragged in the 2D plan: it and its aim point move together; a fixture fitted to a panel snaps back onto the nearest one. */
export function moveFixtureInPlan(store: Store, uid: string, dx: number, dz: number): void {
  updateFixture(store, uid, (f, d) => { moveFixture(f, dx, dz); if (f.fit) snapToPanel(d, f); });
}
export function applyIes(store: Store, uids: readonly string[] | null, data: IesData | null): void {
  updateMany(store, uids, (f) => { if (data) { f.a = data.a; f.p = data.p; f.ies = data.name; } else delete f.ies; });
}

/** Replaces the whole lab file with the one in the text. Returns false (and changes nothing) if it is not a lab file. */
export function applyLabJson(store: Store, text: string): boolean {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return false; }
  if (!isAuraLab(parsed) || !store.state.plan.lighting) return false;
  store.edit((draft) => {
    if (!draft.lighting) return;
    draft.lighting.raw = structuredClone(parsed) as Record<string, unknown>;
    ensureUids(draft);
    syncLighting(draft);
  });
  store.set({ fxSel: null });
  return true;
}
