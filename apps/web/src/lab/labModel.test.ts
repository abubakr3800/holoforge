import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import sample from '../import/fixtures/aura-lab-default-project.json';
import { auraLabToPlan, planToAuraLab } from '../import/auraLab';
import { parseIES } from './ies';
import { dimOf, levelBands } from './labDims';
import {
  MAX_SPOTS, addFixture, addLandscape, applyPreset, copyToNextPanel, distribute, docOf, ensureUids, fixturesOnLevel, kelvin, moveFixture, panelsOf, place, prepareLab, snapToPanel, spotCount, syncLighting,
  PRESETS, type Fx,
} from './labModel';

const fresh = () => docOf(structuredClone(sample) as unknown as Record<string, unknown>);

describe('lab model', () => {
  it('colour temperature matches the lab (2700 K = #ffa757)', () => { expect(kelvin(2700)).toBe('#ffa757'); });
  it('places a wall fixture on a stone panel of the facade', () => {
    const d = fresh(), f = addFixture(d, 'wup', 'front', 0.5, { level: 'hi' })!;
    expect(f.uid).toBe('f1'); expect(f.fit).toBe(1); expect(f.z).toBeGreaterThan(13); expect(f.ty).toBeGreaterThan(f.y);
    expect(snapToPanel(d, f)).toBe(true);
  });
  it('spreads fixtures on both floors and respects the 48-light limit', () => {
    const d = fresh();
    expect(distribute(d, 'grazer', 'front', 6, { level: 'both' })).toBe(12);
    expect(distribute(d, 'grazer', 'front', 16, { level: 'both' })).toBeLessThanOrEqual(MAX_SPOTS);
    expect(spotCount(d)).toBeLessThanOrEqual(MAX_SPOTS);
    distribute(d, 'grazer', 'front', 16, { level: 'both' });
    expect(spotCount(d)).toBe(MAX_SPOTS);
    expect(addFixture(d, 'grazer', 'front', 0.5)).toBeNull();
    expect(new Set(d.fx.map((f) => f.uid)).size).toBe(d.fx.length);
  });
  it('every preset builds and keeps the dimensions', () => {
    for (const p of PRESETS) {
      const d = fresh(); d.dim.hu = 8;
      expect(applyPreset(d, p.id)).toBe(true);
      expect(d.dim.hu).toBe(8);
    }
    const d = fresh(); applyPreset(d, 'down');
    expect(d.fx.length).toBe(20); expect(d.led.i).toBe(0.5);
    applyPreset(d, 'off'); expect(d.led.on).toBe(0); expect(d.fx).toHaveLength(0);
  });
  it('landscape layer replaces itself', () => {
    const d = fresh(); addLandscape(d); const n = d.fx.length; addLandscape(d);
    expect(d.fx).toHaveLength(n); expect(d.fx.every((f) => f.layer === 'land')).toBe(true);
  });
  it('copies to the next panel and moves with the aim point', () => {
    const d = fresh(), f = addFixture(d, 'wup', 'front', 0.5, { level: 'hi' })!, n = copyToNextPanel(d, f, 1)!;
    expect(n.uid).not.toBe(f.uid); expect(n.x).toBeGreaterThan(f.x);
    const before = [f.x, f.tx]; moveFixture(f, 1, 2); expect([f.x - before[0], f.tx - before[1]]).toEqual([1, 1]);
  });
  it('panels exist on every face', () => { const p = panelsOf(dimOf(sample)); for (const k of ['front', 'right', 'back', 'left'] as const) expect(p[k].length).toBeGreaterThan(5); });
  it('place sends spikes to the garden', () => { expect(place(dimOf(sample), 'spike', 'garden', 0.5).z).toBeCloseTo(19.4, 6); });
});

describe('plan integration', () => {
  const plan = () => auraLabToPlan({ ...sample, fx: [] });
  it('puts fixtures on the level of their height', () => {
    const p = produce(plan(), (d) => { const doc = docOf(d.lighting!.raw); addFixture(doc, 'gup', 'front', 0.5); addFixture(doc, 'wup', 'front', 0.5, { level: 'lo' }); addFixture(doc, 'wup', 'front', 0.5, { level: 'hi' }); syncLighting(d); });
    expect(p.lighting!.fixtures).toHaveLength(3);
    expect(['L0', 'L1', 'L2'].map((id) => fixturesOnLevel(p, id).length)).toEqual([1, 1, 1]);
  });
  it('level heights follow the floor heights', () => {
    const p = produce(plan(), (d) => { docOf(d.lighting!.raw).dim.gh = 6; syncLighting(d); });
    const b = levelBands(dimOf(p.lighting!.raw));
    expect(p.levels[0].height).toBeCloseTo(6, 6); expect(p.levels[0].rooms[0].height).toBeCloseTo(5.8, 6);
    expect(p.levels.reduce((n, l) => n + l.height, 0)).toBeCloseTo(b[2].y1, 6);
  });
  it('prepareLab adds ids once, and export drops them', () => {
    const withFx = auraLabToPlan({ ...sample, fx: [{ k: 'grazer', x: 1, y: 0.2, z: 20, i: 3, a: 20, p: 0.8, col: '#ffffff', on: 1 }] });
    const ready = prepareLab(withFx);
    expect((ready.lighting!.raw.fx as Fx[])[0].uid).toBe('f1');
    expect(prepareLab(ready)).toBe(ready);
    expect(ensureUids(produce(ready, () => undefined) as never)).toBe(false);
    expect((planToAuraLab(ready) as { fx: Fx[] }).fx[0]).not.toHaveProperty('uid');
  });
});

describe('old single-level projects', () => {
  it('become three levels when nothing was drawn on them, and are left alone otherwise', () => {
    const three = auraLabToPlan({ ...sample, fx: [{ k: 'grazer', x: 1, y: 0.2, z: 20, i: 3, a: 20, p: 0.8, col: '#ffffff', on: 1 }] });
    const old = produce(three, (d) => { d.levels = [{ ...d.levels[0], height: 12.37 }]; });
    expect(old.levels).toHaveLength(1);
    const fixed = prepareLab(old);
    expect(fixed.levels.map((l) => l.id)).toEqual(['L0', 'L1', 'L2']);
    expect(fixed.lighting!.fixtures).toHaveLength(1);
    const drawn = produce(old, (d) => { d.levels[0].stairs.push({ id: 's1', type: 'straight', start: [0, 0], direction: 0, width: 1, from: 'L0', to: 'L0' }); });
    expect(prepareLab(drawn).levels).toHaveLength(1);
  });
});

describe('IES', () => {
  const ies = ['IESNA:LM-63-2002', 'TILT=NONE', '1 1000 1 5 1 1 2 0 0 0', '1 1 10', '0 10 20 30 40', '0', '1000 800 400 100 0'].join('\n');
  it('turns a curve into a beam cone', () => {
    const d = parseIES(ies, 'x.ies');
    expect(d.pk).toBe(1000); expect(d.t50).toBeGreaterThan(10); expect(d.t50).toBeLessThan(30); expect(d.a).toBeGreaterThan(20); expect(d.p).toBeGreaterThanOrEqual(0);
  });
  it('rejects a file that is not IES', () => { expect(() => parseIES('hello', 'a')).toThrow(); });
});
