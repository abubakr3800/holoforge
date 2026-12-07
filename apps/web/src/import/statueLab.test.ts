import { describe, expect, it } from 'vitest';
import { roomRing, validateRoom } from '@holoforge/plan-kernel';
import sample from './fixtures/statue-lab-project.json';
import { isStatueLab, planToStatueLab, readStatueLab, statueLabToPlan, surfaceOf } from './statueLab';
import { parseEnvironmentText } from './importEnvironment';

describe('statue lab import', () => {
  it('recognises the file and nothing else', () => {
    expect(isStatueLab(sample)).toBe(true);
    expect(isStatueLab({ schema: 'holoforge.environment/1' })).toBe(false);
    expect(isStatueLab(null)).toBe(false);
  });

  it('tells floor, ceiling and walls apart from the rotation', () => {
    expect(surfaceOf([-Math.PI / 2, 0, 0])).toBe('floor');
    expect(surfaceOf([Math.PI / 2, 0, 0])).toBe('ceiling');
    expect(surfaceOf([0, 0, 0])).toBe('wall');
    expect(surfaceOf([0, Math.PI / 2, 0])).toBe('wall');
  });

  it('reads the sample: 12 x 4 x 6 m, floor and back wall visible, the rest hidden', () => {
    const lab = readStatueLab(sample);
    expect([lab.width, lab.depth, lab.height]).toEqual([12, 4, 6]);
    expect(lab.planes.map((p) => [p.surface, p.visible])).toEqual([['floor', true], ['wall', true], ['wall', false], ['wall', false], ['ceiling', false]]);
    expect(lab.planes[0].size).toEqual([12, 4]);   // floor: width x depth
    expect(lab.planes[1].size).toEqual([12, 6]);   // back wall: width x height
    expect(lab.planes[2].size).toEqual([4, 6]);    // side wall: depth x height
    expect(lab.planes[0].color).toBe('#837c75');
    expect(lab.globals.amb).toBe(3);
  });

  it('builds a valid one-room plan of the same size', () => {
    const plan = statueLabToPlan(sample);
    const room = plan.levels[0].rooms[0];
    expect(room.height).toBe(6);
    expect(validateRoom(plan, room.id).filter((i) => i.severity === 'error')).toEqual([]);
    const ring = roomRing(plan, room)!;
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]).toEqual([-6, 6, -2, 2]);
    expect(Object.keys(room.finish ?? {}).sort()).toEqual(['ceiling', 'floor', 'wall']);
  });

  it('survives a round trip back to the lab format', () => {
    const back = planToStatueLab(statueLabToPlan(sample))!;
    expect(back).toEqual(sample);
  });

  it('is tolerant of missing and odd values', () => {
    const lab = readStatueLab({ v: 1, G: {}, R: [{ mt: { c: 'red', r: 9 } }, null] });
    expect(lab.height).toBe(3);
    expect(lab.planes[0].color).toBe('#cccccc');
    expect(lab.planes[0].roughness).toBe(1);
    expect(lab.planes).toHaveLength(2);
  });

  it('import picks the right reader', () => {
    expect(parseEnvironmentText(JSON.stringify(sample)).kind).toBe('statue-lab');
    const holo = parseEnvironmentText(JSON.stringify(statueLabToPlan(sample)));
    expect(holo.kind).toBe('holoforge');
    expect(holo.plan.lab?.width).toBe(12);        // the lab block survives a Holoforge export / import
    expect(() => parseEnvironmentText('{"hello":1}')).toThrow();
    expect(() => parseEnvironmentText('nope')).toThrow();
  });
});
