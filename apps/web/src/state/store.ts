/**
 * The one place application state lives. Small on purpose: a state object, a way to change it,
 * and subscribers that are told which keys changed. Plan edits go through `edit()`, which uses
 * immer so a change never mutates the old plan: that is what lets Step 3 add undo/redo from patches.
 */
import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer';
import { createEmptyPlan, findRow, parseFixtureId, type Id, type Plan } from '@holoforge/plan-kernel';
import type { Lang } from '../i18n';
import type { Unit } from '../units';

enablePatches();

export type Theme = 'dark' | 'light';
export type ToolId = 'select' | 'room' | 'draw' | 'attach' | 'cut' | 'door' | 'window' | 'fixture';
export type Mode = 'plan' | 'view3d' | 'walk';
const HISTORY_LIMIT = 200;

export interface AppState {
  plan: Plan;
  name: string;
  levelId: Id;
  selection: Id[];
  lang: Lang;
  theme: Theme;
  unit: Unit;
  mode: Mode;
  tool: ToolId;
  snap: boolean;
  /** How many steps can be undone / redone (the buttons read these). */
  undoCount: number;
  redoCount: number;
}
export type Changed = ReadonlySet<keyof AppState>;
type Listener = (state: AppState, changed: Changed) => void;

const PREFS = 'hf.prefs';

function loadPrefs(): Partial<Pick<AppState, 'lang' | 'theme' | 'unit'>> {
  try { return JSON.parse(localStorage.getItem(PREFS) ?? '{}'); } catch { return {}; }
}

export class Store {
  private s: AppState;
  private listeners = new Set<Listener>();

  constructor() {
    const prefs = loadPrefs();
    const plan = createEmptyPlan();
    this.s = {
      plan, name: 'Untitled environment', levelId: plan.levels[0].id, selection: [],
      lang: prefs.lang === 'ar' ? 'ar' : 'en', theme: prefs.theme === 'light' ? 'light' : 'dark',
      unit: prefs.unit === 'cm' || prefs.unit === 'mm' ? prefs.unit : 'm',
      mode: 'plan', tool: 'select', snap: true, undoCount: 0, redoCount: 0,
    };
  }

  get state(): AppState { return this.s; }

  set(patch: Partial<AppState>): void {
    const changed = new Set<keyof AppState>();
    for (const k of Object.keys(patch) as (keyof AppState)[]) if (patch[k] !== this.s[k]) changed.add(k);
    if (changed.size === 0) return;
    this.s = { ...this.s, ...patch };
    if (changed.has('lang') || changed.has('theme') || changed.has('unit')) this.savePrefs();
    for (const l of [...this.listeners]) l(this.s, changed);
  }

  private past: { redo: Patch[]; undo: Patch[] }[] = [];
  private future: { redo: Patch[]; undo: Patch[] }[] = [];

  /**
   * Changes the plan through a function that mutates a draft; the old plan object is left untouched.
   * The change is recorded as patches (what changed, and how to reverse it), so undo/redo store a few
   * bytes per edit instead of a copy of the plan. An edit that changes nothing is not recorded.
   */
  edit(fn: (draft: Plan) => void): void {
    const [plan, redo, undo] = produceWithPatches(this.s.plan, fn);
    if (redo.length === 0) return;
    this.past.push({ redo, undo });
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.set({ plan, ...this.counts(), selection: this.s.selection.filter((id) => this.roomExists(plan, id)) });
  }

  undo(): void {
    const step = this.past.pop();
    if (!step) return;
    this.future.push(step);
    const plan = applyPatches(this.s.plan, step.undo);
    this.set({ plan, ...this.counts(), selection: this.s.selection.filter((id) => this.roomExists(plan, id)) });
  }

  redo(): void {
    const step = this.future.pop();
    if (!step) return;
    this.past.push(step);
    const plan = applyPatches(this.s.plan, step.redo);
    this.set({ plan, ...this.counts(), selection: this.s.selection.filter((id) => this.roomExists(plan, id)) });
  }

  /** Replaces the whole plan (opening a file). History is cleared because old patches no longer apply. */
  load(plan: Plan, name?: string): void {
    this.past = []; this.future = [];
    this.set({ plan, levelId: plan.levels[0].id, selection: [], mode: 'plan', tool: 'select', ...(name ? { name } : {}), ...this.counts() });
  }

  private counts() { return { undoCount: this.past.length, redoCount: this.future.length }; }
  /** Whether a selected id still exists after an edit: a fixture (`fx:<n>`), a room or an opening. Anything else is dropped. */
  private roomExists(plan: Plan, id: Id): boolean {
    const lamp = parseFixtureId(id);
    if (lamp !== null) return findRow(plan, lamp) !== undefined; // without this a fixture lost its selection (and its gizmo) on every edit
    return plan.levels.some((l) => l.rooms.some((r) => r.id === id) || l.openings.some((o) => o.id === id));
  }

  subscribe(l: Listener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }

  private savePrefs(): void {
    try { localStorage.setItem(PREFS, JSON.stringify({ lang: this.s.lang, theme: this.s.theme, unit: this.s.unit })); } catch { /* private mode */ }
  }
}
