/**
 * PURPOSE   The one place the UI keeps its state: the plan (from plan-kernel), the selection, the tool and view settings.
 * GOTCHA    For now the plan is changed in place and views redraw through subscribe(). Immer patches, undo/redo and
 *           autosave replace this in milestone E1 (plan section 10); the kernel functions used here do not change.
 */
import {
  createEmptyPlan, createRoom, createRoomFromSize, findLevel, VertexIndex, snapMm,
  type CreateRoomResult, type Id, type Issue, type Level, type Plan, type Vec2,
} from '@holoforge/plan-kernel';

export type Unit = 'm' | 'cm' | 'mm';
export type Tool = 'select' | 'roomSize';
export type Theme = 'dark' | 'light';

export const S = {
  plan: createEmptyPlan() as Plan,
  index: new VertexIndex(),
  levelId: 'L0' as Id,
  selected: null as Id | null,
  tool: 'select' as Tool,
  unit: 'm' as Unit,
  theme: 'dark' as Theme,
  /** Size typed in the "room by size" bar, in metres. */
  size: { width: 6, depth: 4 },
};

const subscribers = new Set<() => void>();
export const subscribe = (fn: () => void) => { subscribers.add(fn); };
export const emit = () => subscribers.forEach((fn) => fn());

export const level = (): Level => findLevel(S.plan, S.levelId)!;

const FACTOR: Record<Unit, number> = { m: 1, cm: 100, mm: 1000 };
/** Metres -> the unit shown on screen. */
export const toUnit = (m: number): number => m * FACTOR[S.unit];
/** The unit typed on screen -> metres, rounded to 1 mm like every typed value (plan section 6.3). */
export const fromUnit = (v: number): number => snapMm(v / FACTOR[S.unit]);
export const fmt = (m: number): string => String(Math.round(toUnit(m) * 1000) / 1000);

export function setTool(tool: Tool): void { S.tool = tool; emit(); }
export function select(id: Id | null): void { S.selected = id; emit(); }

export function newPlan(): void {
  S.plan = createEmptyPlan(); S.index = new VertexIndex(); S.levelId = 'L0'; S.selected = null;
}

/** Adds a width x depth room at `origin`. The kernel validates it and reports warnings (overlap) or errors. */
export function addRoomBySize(width: number, depth: number, origin: Vec2): CreateRoomResult {
  const r = createRoomFromSize(S.plan, S.index, S.levelId, width, depth, origin);
  if (r.ok) S.selected = r.room.id;
  emit();
  return r;
}

/** A small plan that exercises the kernel: shared 0.2 m wall gaps, a corridor, and an L-shaped room. */
export function loadSample(): Issue[] {
  newPlan();
  const rooms: { points: Vec2[]; en: string; ar: string; height?: number }[] = [
    { points: [[0, 0], [6, 0], [6, 4], [0, 4]], en: 'Office', ar: 'مكتب', height: 3 },
    { points: [[6.2, 0], [10.2, 0], [10.2, 4], [6.2, 4]], en: 'Meeting room', ar: 'غرفة اجتماعات' },
    { points: [[0, 4.2], [10.2, 4.2], [10.2, 5.8], [0, 5.8]], en: 'Corridor', ar: 'ممر' },
    { points: [[0, 6], [5, 6], [5, 8], [3, 8], [3, 10], [0, 10]], en: 'Lobby', ar: 'ردهة' },
  ];
  const problems: Issue[] = [];
  for (const r of rooms) {
    const res = createRoom(S.plan, S.index, S.levelId, { points: r.points, name: { en: r.en, ar: r.ar }, height: r.height });
    if (!res.ok) problems.push(...res.issues);
  }
  S.selected = null; emit();
  return problems;
}
