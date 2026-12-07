import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectVersion, migrateToLatest, validateProject, MigrationError } from '../src';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8'));
const v1 = fx('v1_sample.json');

describe('v1 -> v2 migration', () => {
  it('detects versions', () => {
    expect(detectVersion(v1)).toBe(1);
    expect(detectVersion({ schema: 'holoforge.project/2' })).toBe(2);
    expect(() => detectVersion({ hello: 1 })).toThrow(MigrationError);
    expect(() => detectVersion({ schema: 'other/9' })).toThrow(/Unknown schema/);
  });

  it('matches the golden v2 file shared with the PHP migrator', () => {
    const out = migrateToLatest(v1);
    if (!existsSync(new URL('../fixtures/v2_expected.json', import.meta.url))) throw new Error('golden missing: run npm run golden');
    expect(out).toEqual(fx('v2_expected.json'));
  });

  it('turns fixtures into rows of numbers, one type catalog', () => {
    const out = migrateToLatest(v1);
    expect(out.fixtures.rows).toHaveLength(3);
    expect(out.fixtureTypes.map((t) => t.id)).toEqual(['grazer', 'washer', 'uplight', 'downlight', 'updown', 'flood']);
    expect(out.fixtures.rows[0]).toEqual([0, 4.1, 0.2, 21, 4.1, 14, 15, 0xffcc88, 3.5, 20, 0.8, 1, 0]);
    expect(out.fixtures.rows[1][11]).toBe(0);   // on:0
    expect(out.fixtures.rows[2][11]).toBe(1);   // on:true
    expect(out.intensityUnit).toBe('legacy-r128');
  });

  it('produces a schema-valid document', () => {
    expect(validateProject(migrateToLatest(v1))).toEqual({ ok: true, errors: [] });
  });

  it('rejects unknown fixture types and bad fields with stable codes', () => {
    const bad = { ...v1, fx: [{ ...v1.fx[0], k: 'laser' }] };
    expect(() => migrateToLatest(bad)).toThrow(/unknown type 'laser'/);
    const bad2 = { ...v1, fx: [{ ...v1.fx[0], x: 'oops' }] };
    expect(() => migrateToLatest(bad2)).toThrow(/field 'x'/);
    const bad3 = { ...v1, fx: [{ ...v1.fx[0], col: 'red' }] };
    expect(() => migrateToLatest(bad3)).toThrow(/invalid colour/);
  });

  it('is idempotent on v2 and refuses newer schemas', () => {
    const v2 = migrateToLatest(v1);
    expect(migrateToLatest(v2)).toEqual(v2);
    expect(() => migrateToLatest({ ...v2, schema: 'holoforge.project/3' })).toThrow(/newer/);
  });
});

describe('v2 validation', () => {
  const good = () => structuredClone(migrateToLatest(v1));
  it('catches row width and type index errors', () => {
    const d = good(); d.fixtures.rows[0].pop();
    expect(validateProject(d).errors.join()).toMatch(/expected 13/);
    const e = good(); e.fixtures.rows[0][0] = 99;
    expect(validateProject(e).errors.join()).toMatch(/unknown fixture type 99/);
  });
  it('catches unknown keys and bad assignments', () => {
    const d = good() as any; d.surprise = 1;
    expect(validateProject(d).ok).toBe(false);
    const e = good(); e.assignments = { 'part:facade': 'm_missing' };
    expect(validateProject(e).errors.join()).toMatch(/missing material/);
  });
});
