/** One entry point for "Import": works out which kind of JSON file it is and returns a Holoforge environment. */
import { SCHEMA_ID, type Plan } from '@holoforge/plan-kernel';
import { isStatueLab, statueLabToPlan } from './statueLab';
import { auraLabToPlan, isAuraLab } from './auraLab';

export const isPlan = (x: unknown): x is Plan => {
  const p = x as Plan;
  return !!p && p.schema === SCHEMA_ID && Array.isArray(p.levels) && p.levels.length > 0 && typeof p.vertices === 'object' && typeof p.wallThickness === 'number';
};

export type ImportKind = 'holoforge' | 'statue-lab' | 'aura-lab';

/** Throws when the text is not JSON, or is neither a Holoforge environment nor a Statue Lab project. */
export function parseEnvironmentText(text: string): { plan: Plan; kind: ImportKind } {
  const data: unknown = JSON.parse(text);
  if (isPlan(data)) return { plan: data, kind: 'holoforge' };
  if (isStatueLab(data)) return { plan: statueLabToPlan(data), kind: 'statue-lab' };
  if (isAuraLab(data)) return { plan: auraLabToPlan(data), kind: 'aura-lab' };
  throw new Error('unknown format');
}
