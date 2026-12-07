import { describe, expect, it } from 'vitest';
import { validateRoom } from '@holoforge/plan-kernel';
import sample from './fixtures/aura-lab-default-project.json';
import statue from './fixtures/statue-lab-project.json';
import { auraLabToPlan, isAuraLab, planToAuraLab, readFixtures } from './auraLab';
import { parseEnvironmentText } from './importEnvironment';

const withFixtures = { ...sample, fx: [{ k: 'grazer', x: 4.1, y: 0.2, z: 21, tx: 4.1, ty: 14, tz: 15, i: 3.5, a: 20, p: 0.8, col: '#ffcc88', on: 1 }, { k: 'flood', x: -6, y: 0.3, z: 30.5, i: 6, a: 45, p: 0.5, col: 'bad', on: 0 }] };

describe('aura lab import', () => {
  it('recognises the lab file and not the other formats', () => {
    expect(isAuraLab(sample)).toBe(true);
    expect(isAuraLab(statue)).toBe(false);
    expect(isAuraLab({ schema: 'holoforge.environment/1', fx: [] })).toBe(false);
    expect(isAuraLab({ hello: 1 })).toBe(false);
  });
  it('builds three levels, each a valid 44 x 26 m room, stacking to the building height', () => {
    const plan = auraLabToPlan(sample);
    expect(plan.levels.map((l) => l.id)).toEqual(['L0', 'L1', 'L2']);
    expect(plan.levels.reduce((n, l) => n + l.height, 0)).toBeCloseTo(12.17, 2);
    for (const level of plan.levels) {
      const room = level.rooms[0];
      expect(room.height).toBeCloseTo(level.height - level.slab, 6);
      expect(validateRoom(plan, room.id).filter((i) => i.severity === 'error')).toEqual([]);
    }
    expect(plan.lighting?.sky).toBe('dusk');
    expect(plan.lighting?.exposure).toBe(1.05);
  });
  it('reads fixtures and survives odd values', () => {
    const fx = readFixtures(withFixtures);
    expect(fx).toHaveLength(2);
    expect(fx[0]).toMatchObject({ kind: 'grazer', on: true, angle: 20, color: '#ffcc88' });
    expect(fx[1]).toMatchObject({ on: false, color: '#ffffff', target: [-6, 0, 30.5] });
  });
  it('round-trips the original file', () => {
    expect(planToAuraLab(auraLabToPlan(withFixtures))).toEqual(withFixtures);
  });
  it('the import picks it up', () => {
    expect(parseEnvironmentText(JSON.stringify(sample)).kind).toBe('aura-lab');
    expect(parseEnvironmentText(JSON.stringify(statue)).kind).toBe('statue-lab');
  });
});
