/** Runs a kernel edit through the store, so it is undoable, and tells the person what happened. */
import type { EditResult, Plan } from '@holoforge/plan-kernel';
import type { Store } from '../state/store';
import { showIssues } from './toast';

/**
 * `fn` receives a draft of the plan. If the kernel refuses (ok: false) it changed nothing, so the store records
 * no history step; the reasons are shown as error messages. Warnings (such as an overlap) are shown but the edit stays.
 */
export function runEdit(store: Store, fn: (draft: Plan) => EditResult): EditResult {
  const box: { result: EditResult } = { result: { ok: false, issues: [] } };
  store.edit((draft) => { box.result = fn(draft); });
  const { result } = box;
  showIssues(result.ok ? result.warnings : result.issues);
  return result;
}
