import { describe, expect, it } from 'vitest';
import { createEmptyPlan } from '../src/plan';
import { addModelProp, addProp, propFootprint, removeProp, updateProp, MAX_MODEL_BYTES, MODEL_DATA_PREFIX } from '../src/models';

const asset = (extra = 'AAAA') => ({ name: 'chair.glb', data: MODEL_DATA_PREFIX + extra, bytes: 3, size: [0.5, 1, 0.5] as [number, number, number] });
const fresh = () => { const plan = createEmptyPlan(); return { plan, level: plan.levels[0].id }; };

describe('GLB props', () => {
  it('adds a model and a prop, and reuses an identical model', () => {
    const { plan, level } = fresh();
    const a = addModelProp(plan, level, asset(), { position: [1, 0, 2] });
    expect(a.ok).toBe(true);
    const b = addModelProp(plan, level, asset());
    expect(b.ok && a.ok && b.modelId === a.modelId).toBe(true);
    expect(Object.keys(plan.models ?? {})).toHaveLength(1);
    expect(plan.levels[0].props.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(plan.levels[0].props[0]).toMatchObject({ asset: 'g1', position: [1, 0, 2], scale: 1, collides: false });
  });
  it('refuses a bad model or placement and changes nothing', () => {
    const { plan, level } = fresh();
    const before = JSON.stringify(plan);
    expect(addModelProp(plan, level, { ...asset(), data: 'data:text/plain;base64,AA' }).ok).toBe(false);
    expect(addModelProp(plan, level, { ...asset(), bytes: MAX_MODEL_BYTES + 1 }).ok).toBe(false);
    expect(addModelProp(plan, level, { ...asset(), size: [0, 0, 0] }).ok).toBe(false);
    expect(addModelProp(plan, level, asset(), { scale: 0 }).ok).toBe(false);
    expect(addModelProp(plan, level, asset(), { position: [NaN, 0, 0] }).ok).toBe(false);
    expect(addModelProp(plan, 'nope', asset()).ok).toBe(false);
    expect(JSON.stringify(plan)).toBe(before);
  });
  it('updates a prop, keeps the plan on a refused edit, and drops the flag when off', () => {
    const { plan, level } = fresh();
    const r = addModelProp(plan, level, asset(), { reference: true });
    expect(r.ok && plan.levels[0].props[0].reference).toBe(true);
    expect(updateProp(plan, 'p1', { scale: 2, rotationY: 1.5, reference: false }).ok).toBe(true);
    expect(plan.levels[0].props[0]).toMatchObject({ scale: 2, rotationY: 1.5 });
    expect('reference' in plan.levels[0].props[0]).toBe(false);
    expect(updateProp(plan, 'p1', { scale: -1 }).ok).toBe(false);
    expect(plan.levels[0].props[0].scale).toBe(2);
    expect(updateProp(plan, 'zzz', { scale: 1 }).ok).toBe(false);
  });
  it('removes the model when its last prop goes', () => {
    const { plan, level } = fresh();
    const r = addModelProp(plan, level, asset());
    if (!r.ok) throw new Error('add failed');
    addProp(plan, level, r.modelId);
    expect(removeProp(plan, 'p1').ok).toBe(true);
    expect(plan.models?.[r.modelId]).toBeDefined();
    expect(removeProp(plan, 'p2').ok).toBe(true);
    expect(plan.models).toBeUndefined();
  });
  it('gives the ground outline of a prop, scaled and turned', () => {
    const { plan, level } = fresh();
    addModelProp(plan, level, { ...asset(), size: [2, 1, 4] }, { position: [10, 0, 20], scale: 2 });
    const ring = propFootprint(plan, plan.levels[0].props[0])!;
    expect(ring.map(([x, z]) => [Math.round(x * 1e6) / 1e6, Math.round(z * 1e6) / 1e6])).toEqual([[8, 16], [12, 16], [12, 24], [8, 24]]);
    updateProp(plan, 'p1', { rotationY: Math.PI / 2 });
    const turned = propFootprint(plan, plan.levels[0].props[0])!;
    const xs = turned.map(([x]) => x), zs = turned.map(([, z]) => z);
    expect([Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([8, 4]);
    expect(propFootprint(plan, { ...plan.levels[0].props[0], asset: 'zzz' })).toBeNull();
  });
});
