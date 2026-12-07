import { describe, expect, it } from 'vitest';
import { VertexIndex, addOpening, createEmptyPlan, createRoomFromSize } from '@holoforge/plan-kernel';
import sample from '../import/fixtures/aura-lab-default-project.json';
import { auraLabToPlan } from '../import/auraLab';
import { doorLinks, levelBase, stairGeometry, stairsOnLevel } from './stairs';

describe('stairs', () => {
  it('uses the facade floors for an Aura scene', () => {
    const p = auraLabToPlan(sample);
    expect(levelBase(p, 'L0')).toBe(0); expect(levelBase(p, 'L1')).toBeCloseTo(5.2, 6);
    const g = stairGeometry(p, { start: [0, 0], direction: 0, width: 1.2, from: 'L0', to: 'L1' })!;
    expect(g.rise).toBeCloseTo(5.2, 6); expect(g.steps).toBe(30); expect(g.riser).toBeLessThanOrEqual(0.175 + 1e-9);
    expect(g.outline[1][0]).toBeCloseTo(g.run, 6); expect(g.treads).toHaveLength(29);
  });
  it('is null when the two levels are the same floor or missing', () => {
    const p = createEmptyPlan();
    expect(stairGeometry(p, { start: [0, 0], direction: 0, width: 1, from: 'L0', to: 'L0' })).toBeNull();
    expect(stairGeometry(p, { start: [0, 0], direction: 0, width: 1, from: 'L0', to: 'L9' })).toBeNull();
  });
  it('shows on both levels it joins', () => {
    const p = auraLabToPlan(sample);
    p.levels[0].stairs.push({ id: 's1', type: 'straight', start: [0, 0], direction: 0, width: 1.2, from: 'L0', to: 'L1' });
    expect(stairsOnLevel(p, 'L0')).toHaveLength(1); expect(stairsOnLevel(p, 'L1')).toHaveLength(1); expect(stairsOnLevel(p, 'L2')).toHaveLength(0);
  });
});

describe('door links', () => {
  it('a door between two rooms leads to the other room; on an outer wall it leads outside', () => {
    const p = createEmptyPlan(), idx = new VertexIndex(p.vertices);
    const a = createRoomFromSize(p, idx, 'L0', 4, 4, [0, 0]), b = createRoomFromSize(p, idx, 'L0', 4, 4, [4.2, 0]);
    if (!a.ok || !b.ok) throw new Error('rooms');
    const ra = a.room;
    // find the edge of room a that faces room b (the right-hand side, x = 4) and one that faces nothing
    const ring = ra.ring.map((id) => p.vertices[id]);
    const edge = (test: (u: readonly [number, number], v: readonly [number, number]) => boolean) => ring.findIndex((u, i) => test(u, ring[(i + 1) % ring.length]));
    const shared = edge((u, v) => u[0] === 4 && v[0] === 4), outer = edge((u, v) => u[0] === 0 && v[0] === 0);
    expect(shared).toBeGreaterThanOrEqual(0);
    const d1 = addOpening(p, ra.id, shared, { type: 'door', width: 1, height: 2.1, sill: 0, offset: 1 });
    const d2 = addOpening(p, ra.id, outer, { type: 'door', width: 1, height: 2.1, sill: 0, offset: 1 });
    expect(d1.ok && d2.ok).toBe(true);
    const links = doorLinks(p, p.levels[0]);
    expect(links).toHaveLength(2);
    expect(links.find((l) => d1.ok && l.id === d1.opening.id)!.to?.id).toBe(b.room.id);
    expect(links.find((l) => d2.ok && l.id === d2.opening.id)!.to).toBeNull();
  });
});
