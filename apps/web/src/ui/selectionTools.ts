/** Whole-selection actions for the plan: select every room, move them together, delete them. */
import { parseFixtureId, removeFixtures, bbox, findLevel, moveRooms, removeOpening, removeRoom, roomRing } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { runEdit } from './actions';
import { moveDialog } from './moveDialog';
import { toast } from './toast';

const ar = () => document.documentElement.lang === 'ar';

/** Ids of the selected rooms on the open level (doors and windows are left out). */
export function selectedRooms(store: Store): string[] {
  const level = findLevel(store.state.plan, store.state.levelId);
  const rooms = new Set((level?.rooms ?? []).map((r) => r.id));
  return store.state.selection.filter((id) => rooms.has(id));
}

export function selectAllRooms(store: Store): void {
  const level = findLevel(store.state.plan, store.state.levelId);
  const ids = (level?.rooms ?? []).map((r) => r.id);
  store.set({ selection: ids });
  if (ids.length) toast(ar() ? `اتحدد ${ids.length} غرفة` : `${ids.length} rooms selected`);
}

/** Bounding box of the rooms, or null when there is nothing to measure. */
export function boxOf(store: Store, ids: readonly string[]) {
  const { plan, levelId } = store.state;
  const level = findLevel(plan, levelId);
  const pts = (level?.rooms ?? []).filter((r) => ids.includes(r.id)).flatMap((r) => roomRing(plan, r) ?? []);
  return pts.length ? bbox(pts) : null;
}

export async function moveSelected(store: Store, onDone?: () => void): Promise<void> {
  const ids = selectedRooms(store), b = boxOf(store, ids);
  if (!ids.length || !b) return;
  const choice = await moveDialog(ids.length, [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2]);
  if (!choice || (choice.dx === 0 && choice.dz === 0)) return;
  runEdit(store, (p) => moveRooms(p, ids, choice.dx, choice.dz));
  onDone?.();
}

export function deleteSelected(store: Store): void {
  const ids = [...store.state.selection];
  if (!ids.length) return;
  store.edit((p) => { for (const id of ids) { const lamp = parseFixtureId(id);
    if (lamp !== null) removeFixtures(p, [lamp]); else if (id.startsWith('o')) removeOpening(p, id); else removeRoom(p, id); } });
  toast(ar() ? `اتمسح ${ids.length}` : `Deleted ${ids.length}`);
}
