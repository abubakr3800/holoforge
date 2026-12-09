import { describe, expect, it } from 'vitest';
import { addFixtureType, addIesProfile, createEmptyPlan, ensureFixtures, parseIes, type Plan } from '@holoforge/plan-kernel';
import { cookieFor, outerAngle, unitFlux } from './iesCookie';

describe('light shape (IES cookie)', () => {
  it('a beam-only spot keeps its lumens and spills past the beam', () => {
    const p: Plan = createEmptyPlan(); ensureFixtures(p);
    const type = p.fixtures!.types[0]; // downlight 900 lm, 60 degree beam
    const c = cookieFor(p, type)!;
    expect(c.outer).toBeGreaterThan(type.beam / 2 * 1.5); // light well past the beam edge: that is what reaches up a wall
    expect(c.outer).toBeLessThanOrEqual(80);
    const t = new Float32Array(1801).map((_, i) => Math.exp(-Math.LN2 * Math.pow((i * 0.05) / 30, 2.5)));
    expect(c.peakCd * unitFlux(t)).toBeCloseTo(900, 0);
    expect(outerAngle(t)).toBeCloseTo(c.outer, 5);
  });
  it('an IES type uses the file and omni types get none', () => {
    const p: Plan = createEmptyPlan(); ensureFixtures(p);
    expect(cookieFor(p, p.fixtures!.types.find((t) => t.omni)!)).toBeNull();
    const ies = ['IESNA:LM-63-2002', 'TILT=NONE', '1 1000 1 7 1 1 2 0 0 0', '1 1 10', '0 15 30 45 60 75 90', '0', '1000 950 700 300 80 20 0'].join('\n');
    const r = parseIes(ies, 'ies1'); expect(r.ok).toBe(true);
    if (r.ok) addIesProfile(p, r.profile);
    addFixtureType(p, { name: { en: 'IES spot', ar: 'IES' }, ies: 'ies1', beam: 60, lumens: 1000 });
    const type = p.fixtures!.types[p.fixtures!.types.length - 1];
    expect(type.ies).toBe('ies1');
    const c = cookieFor(p, type)!;
    expect(c.outer).toBeGreaterThan(75); // 20 cd at 75 degrees is still 2 % of the peak
  });
});
