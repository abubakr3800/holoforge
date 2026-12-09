import { describe, expect, it } from 'vitest';
import { F, addFixture, addFixtureType, collectIes, createEmptyPlan, duplicateFixtureType, ensureFixtures, fixtureTypeUsage, parseIes, removeFixtureType, setFixtureIes, setFixtureModel, storeIesProfile, useFixtureModel, type Plan } from '../src';

const IES = ['IESNA:LM-63-2002', 'TILT=NONE', '1 1000 1 7 1 1 2 0 0 0', '1 1 10', '0 15 30 45 60 75 90', '0', '1000 950 700 300 80 20 0'].join('\n');
const glb = { name: 'lamp', data: 'data:model/gltf-binary;base64,AAAA', bytes: 3, size: [0.2, 0.1, 0.2] as [number, number, number] };

function plan(): Plan {
  const p = createEmptyPlan(); ensureFixtures(p);
  return p;
}

describe('fixture library', () => {
  it('the same IES file is stored once and shared by types', () => {
    const p = plan();
    const a = parseIes(IES, 'a'), b = parseIes(IES, 'b');
    if (!a.ok || !b.ok) throw new Error('parse');
    const ra = storeIesProfile(p, a.profile), rb = storeIesProfile(p, b.profile);
    expect(rb.reused).toBe(true); expect(rb.id).toBe(ra.id);
    expect(setFixtureIes(p, 0, ra.id!).ok).toBe(true);
    expect(setFixtureIes(p, 1, rb.id!).ok).toBe(true);
    expect(Object.keys(p.ies!)).toHaveLength(1);
    expect(p.fixtures!.types[0].lumens).toBe(Math.round(a.profile.lumens));
    setFixtureIes(p, 0, null); setFixtureIes(p, 1, null);
    expect(p.ies).toBeUndefined(); // unused profiles go
  });
  it('a model is shared between types and dropped when nothing uses it', () => {
    const p = plan();
    expect(setFixtureModel(p, 0, glb)).toBeNull();
    const id = p.fixtures!.types[0].model!;
    expect(useFixtureModel(p, 1, id)).toBeNull();
    expect(Object.keys(p.models!)).toHaveLength(1);
    expect(useFixtureModel(p, 1, 'nope')).not.toBeNull();
    useFixtureModel(p, 0, null); useFixtureModel(p, 1, null);
    expect(p.models).toBeUndefined();
  });
  it('duplicate and remove a type, moving its fixtures', () => {
    const p = plan();
    const d = duplicateFixtureType(p, 0);
    expect(d.ok).toBe(true);
    const n = p.fixtures!.types.length;
    expect(new Set(p.fixtures!.types.map((t) => t.id)).size).toBe(n);
    addFixture(p, { type: d.index!, level: 0, x: 1, z: 1 });
    addFixture(p, { type: 2, level: 0, x: 2, z: 2 });
    expect(fixtureTypeUsage(p)[d.index!]).toBe(1);
    expect(removeFixtureType(p, d.index!, d.index!).ok).toBe(false); // used: needs a replacement
    expect(removeFixtureType(p, 1, 0).ok).toBe(true);                 // unused type before the others: indexes shift
    expect(p.fixtures!.rows.map((r) => r[F.t])).toEqual([d.index! - 1, 1]);
    expect(removeFixtureType(p, d.index! - 1, 0).ok).toBe(true);
    expect(p.fixtures!.rows[0][F.t]).toBe(0);
    expect(addFixtureType(p, { name: { en: 'x' } }).ok).toBe(true);
    expect(new Set(p.fixtures!.types.map((t) => t.id)).size).toBe(p.fixtures!.types.length);
    collectIes(p);
  });
});
