import Ajv2020 from 'ajv/dist/2020';
import schema from '../schema/project.v2.schema.json';
import type { ProjectV2 } from './types';

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateShape = ajv.compile(schema);

export interface ValidationResult { ok: boolean; errors: string[] }

/** JSON Schema shape check + the cross-field rules a schema cannot express. */
export function validateProject(doc: unknown): ValidationResult {
  const errors: string[] = [];
  if (!validateShape(doc)) {
    for (const e of validateShape.errors ?? []) errors.push(`${e.instancePath || '/'} ${e.message}`);
    return { ok: false, errors };
  }
  const p = doc as unknown as ProjectV2;
  const width = p.fixtures.cols.length;
  const tCol = p.fixtures.cols.indexOf('t');
  p.fixtures.rows.forEach((row, n) => {
    if (row.length !== width) errors.push(`/fixtures/rows/${n} has ${row.length} values, expected ${width}`);
    else if (tCol >= 0 && (!Number.isInteger(row[tCol]) || row[tCol] < 0 || row[tCol] >= p.fixtureTypes.length)) errors.push(`/fixtures/rows/${n} references unknown fixture type ${row[tCol]}`);
  });
  const ids = new Set<string>();
  for (const m of p.materials) { if (ids.has(m.id)) errors.push(`duplicate material id '${m.id}'`); ids.add(m.id); }
  for (const [part, mid] of Object.entries(p.assignments ?? {})) if (!ids.has(mid)) errors.push(`assignment '${part}' references missing material '${mid}'`);
  return { ok: errors.length === 0, errors };
}
