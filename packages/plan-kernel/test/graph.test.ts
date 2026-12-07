import { describe, expect, it } from 'vitest';
import { addVertex, edgeKey, VertexIndex } from '../src/graph';
import { createEmptyPlan } from '../src/plan';

describe('addVertex', () => {
  it('creates sequential ids', () => {
    const plan = createEmptyPlan(), idx = new VertexIndex(plan.vertices);
    expect(addVertex(plan, idx, 0, 0)).toBe('v1');
    expect(addVertex(plan, idx, 5, 0)).toBe('v2');
    expect(Object.keys(plan.vertices)).toHaveLength(2);
  });
  it('merges a point within 1 cm into the existing vertex', () => {
    const plan = createEmptyPlan(), idx = new VertexIndex(plan.vertices);
    const a = addVertex(plan, idx, 2, 3);
    expect(addVertex(plan, idx, 2.006, 3.004)).toBe(a);
    expect(Object.keys(plan.vertices)).toHaveLength(1);
  });
  it('does not merge at 2 cm, even across a cell boundary', () => {
    const plan = createEmptyPlan(), idx = new VertexIndex(plan.vertices);
    const a = addVertex(plan, idx, 2.009, 3);
    expect(addVertex(plan, idx, 2.031, 3)).not.toBe(a);
  });
  it('merges across a cell boundary when closer than 1 cm', () => {
    const plan = createEmptyPlan(), idx = new VertexIndex(plan.vertices);
    const a = addVertex(plan, idx, 2.009, 3);
    expect(addVertex(plan, idx, 2.011, 3)).toBe(a);
  });
  it('a rebuilt index continues the id sequence', () => {
    const plan = createEmptyPlan(), idx = new VertexIndex(plan.vertices);
    addVertex(plan, idx, 0, 0); addVertex(plan, idx, 9, 9);
    expect(addVertex(plan, new VertexIndex(plan.vertices), 20, 20)).toBe('v3');
  });
  it('stays fast with 20000 vertices', () => {
    const plan = createEmptyPlan(), idx = new VertexIndex(plan.vertices);
    const t = performance.now();
    for (let i = 0; i < 20000; i++) addVertex(plan, idx, (i % 200) * 0.5, Math.floor(i / 200) * 0.5);
    expect(Object.keys(plan.vertices)).toHaveLength(20000);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('edgeKey', () => {
  it('is the same in both directions', () => expect(edgeKey('v2', 'v1')).toBe(edgeKey('v1', 'v2')));
});
