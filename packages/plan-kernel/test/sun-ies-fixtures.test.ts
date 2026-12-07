import { describe, expect, it } from 'vitest';
import { F, VertexIndex, addFixture, addFixtureGrid, addGroup, addIesProfile, addFixtureType, createEmptyPlan, createRoomFromSize, effective, ensureFixtures, fixtureAim, fixtureY, formatHour, lightSources, parseIes, removeFixtures, skyState, sunPosition, typeOptics, updateEnvironment, updateFixtures, updateGroup, candelaAt, environmentOf, dayOfYear, monthDay, type Plan } from '../src';

describe('sun', () => {
  it('equinox noon at latitude 30: due south, 60 degrees high; midnight is below the horizon', () => {
    const s = sunPosition({ hour: 12, day: 80, latitude: 30, north: 0 });
    expect(s.elevation).toBeGreaterThan(59); expect(s.elevation).toBeLessThan(61.5);
    expect(Math.abs(s.azimuth - 180)).toBeLessThan(2);
    expect(s.dir[2]).toBeGreaterThan(0.3); // south is +z when the plan's top faces north
    expect(sunPosition({ hour: 0, day: 80, latitude: 30, north: 0 }).elevation).toBeLessThan(-50);
  });
  it('morning sun is in the east (+x), afternoon in the west (-x); turning the plan turns the sun', () => {
    expect(sunPosition({ hour: 8, day: 80, latitude: 30, north: 0 }).dir[0]).toBeGreaterThan(0.5);
    expect(sunPosition({ hour: 16, day: 80, latitude: 30, north: 0 }).dir[0]).toBeLessThan(-0.5);
    const a = sunPosition({ hour: 12, day: 80, latitude: 30, north: 0 }), b = sunPosition({ hour: 12, day: 80, latitude: 30, north: 90 });
    expect(Math.hypot(a.dir[0] - b.dir[0], a.dir[2] - b.dir[2])).toBeGreaterThan(0.6); // a quarter turn of a sun 0.5 away from vertical
    expect(Math.hypot(...b.dir)).toBeCloseTo(1, 6);
  });
  it('summer noon is higher than winter noon; night has no direct light, day has; overcast kills the sun', () => {
    const el = (day: number) => sunPosition({ hour: 12, day, latitude: 30, north: 0 }).elevation;
    expect(el(172) - el(355)).toBeGreaterThan(40);
    const env = environmentOf(createEmptyPlan());
    expect(skyState({ ...env, hour: 12 }).sunIntensity).toBeGreaterThan(2.5);
    expect(skyState({ ...env, hour: 1 }).sunIntensity).toBe(0);
    expect(skyState({ ...env, hour: 12, weather: 'overcast' }).sunIntensity).toBeLessThan(0.5);
    expect(skyState({ ...env, hour: 1 }).daylight).toBe(0);
  });
  it('updateEnvironment forces every value into range; hours and dates format', () => {
    const p = createEmptyPlan();
    updateEnvironment(p, { hour: 99, day: 900, latitude: 200, north: -90, exposure: 99, fixtureGain: -4 });
    expect(p.environment).toMatchObject({ hour: 24, day: 365, latitude: 66, north: 270, exposure: 3, fixtureGain: 0 });
    expect(formatHour(13.5)).toBe('13:30'); expect(monthDay(dayOfYear(3, 21))).toEqual({ month: 3, day: 21 });
  });
});

/** A small symmetrical downlight in LM-63 format: 0..90 degrees, one horizontal angle. */
const DOWNLIGHT = `IESNA:LM-63-2002
[TEST] demo
[MANUFAC] SC
TILT=NONE
1 1000 1 7 1 1 2 0 0 0
1 1 12
0 15 30 45 60 75 90
0
1000 900 600 300 100 20 0
`;

describe('IES', () => {
  it('reads a downlight: peak, beam (50%) and field (10%) angles, flux', () => {
    const r = parseIes(DOWNLIGHT, 'dl', 'Demo');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.profile;
    expect(p.maxCd).toBe(1000); expect(p.lumens).toBe(1000); expect(p.watts).toBe(12);
    expect(p.beam).toBeCloseTo(70, 6);   // 500 cd is reached 5 degrees... : 600 at 30 and 300 at 45 cross 500 at 35 degrees, so the full angle is 70
    expect(p.field).toBeCloseTo(120, 6); // 100 cd (10%) is exactly at 60 degrees
    expect(candelaAt(p, 0)).toBe(1000); expect(candelaAt(p, 22.5)).toBeCloseTo(750, 5); expect(candelaAt(p, 120)).toBe(0);
  });
  it('reads numbers wrapped over lines, with commas and TILT=INCLUDE, and applies the multiplier', () => {
    const wrapped = DOWNLIGHT.replace('1 1000 1 7 1 1 2 0 0 0', '1 1000 2 7 1 1 2 0 0 0').replace('0 15 30 45 60 75 90', '0, 15, 30\n45 60,75 90');
    const r = parseIes(wrapped, 'a');
    expect(r.ok && r.profile.maxCd).toBe(2000);
    const inc = DOWNLIGHT.replace('TILT=NONE', 'TILT=INCLUDE\n1\n2\n0 90\n1 0.5');
    expect(parseIes(inc, 'b').ok).toBe(true);
  });
  it('refuses files that are not IES, truncated, or all zero', () => {
    expect(parseIes('hello', 'x').ok).toBe(false);
    expect(parseIes(DOWNLIGHT.replace('1000 900 600 300 100 20 0', '1000 900'), 'x').ok).toBe(false);
    expect(parseIes(DOWNLIGHT.replace('1000 900 600 300 100 20 0', '0 0 0 0 0 0 0'), 'x').ok).toBe(false);
    expect(parseIes(DOWNLIGHT.replace('0 15 30 45 60 75 90', '0 15 30 20 60 75 90'), 'x').ok).toBe(false);
  });
});

function room(): Plan {
  const plan = createEmptyPlan();
  createRoomFromSize(plan, new VertexIndex(plan.vertices), 'L0', 20, 20, [0, 0]);
  return plan;
}

describe('fixtures', () => {
  it('a row is 13 numbers; mount decides height: ceiling hangs below the ceiling, floor stands on it', () => {
    const p = room();
    const dl = addFixture(p, { type: 0, level: 0, x: 5, z: 5 });
    expect(dl.ok).toBe(true);
    const row = p.fixtures!.rows[0];
    expect(row).toHaveLength(13);
    expect(fixtureY(p, row)).toBeCloseTo(3.0, 9);              // flush with the 3.0 m ceiling
    updateFixtures(p, [row[F.id]], { mount: 3, h: 0.8 });
    expect(fixtureY(p, row)).toBeCloseTo(2.2, 9);              // a pendant on a 0.8 m cable
    updateFixtures(p, [row[F.id]], { mount: 0, h: 1.4 });
    expect(fixtureY(p, row)).toBeCloseTo(1.4, 9);
    expect(fixtureAim(row).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, -1, 0]);
  });
  it('refuses bad edits and changes nothing', () => {
    const p = room();
    addFixture(p, { type: 0, level: 0, x: 1, z: 1 });
    const before = JSON.stringify(p.fixtures);
    expect(addFixture(p, { type: 99, level: 0, x: 1, z: 1 }).ok).toBe(false);
    expect(addFixture(p, { type: 0, level: 5, x: 1, z: 1 }).ok).toBe(false);
    expect(updateFixtures(p, [1], { dim: 9 }).ok).toBe(false);
    expect(updateFixtures(p, [1, 77], { dim: 1 }).ok).toBe(false);
    expect(addFixtureGrid(p, { type: 0, level: 0, x: 0, z: 0 }, { x0: 0, z0: 0, x1: 1, z1: 1 }, 100, 100).ok).toBe(false);
    expect(JSON.stringify(p.fixtures)).toBe(before);
  });
  it('groups switch and dim many fixtures with one number; removing a group frees its fixtures', () => {
    const p = room();
    const g = addGroup(p, 'Hall');
    addFixtureGrid(p, { type: 0, level: 0, x: 0, z: 0, group: g.id }, { x0: 0, z0: 0, x1: 20, z1: 20 }, 4, 4);
    const tab = p.fixtures!;
    expect(tab.rows).toHaveLength(16);
    expect(effective(tab, tab.rows[0])).toEqual({ on: true, dim: 1 });
    updateGroup(p, g.id, { dim: 0.5 }); expect(effective(tab, tab.rows[0]).dim).toBe(0.5);
    updateGroup(p, g.id, { on: false }); expect(effective(tab, tab.rows[0]).on).toBe(false);
    expect(lightSources(p, { x: 0, y: 1, z: 0 }, 8)).toHaveLength(0);
    expect(removeFixtures(p, [tab.rows[0][F.id]]).ok).toBe(true); expect(tab.rows).toHaveLength(15);
  });
  it('lightSources never creates more lights than the budget, picks the nearest first, and keeps the total light when merging far ones', () => {
    const p = room();
    addFixtureGrid(p, { type: 0, level: 0, x: 0, z: 0 }, { x0: 0, z0: 0, x1: 20, z1: 20 }, 20, 20); // 400 downlights
    const cam = { x: 1, y: 1.7, z: 1 };
    const src = lightSources(p, cam, 16);
    expect(src.length).toBeLessThanOrEqual(16);
    const near = src.filter((s) => s.count === 1);
    expect(near).toHaveLength(12);
    expect(Math.max(...near.map((s) => Math.hypot(s.x - cam.x, s.z - cam.z)))).toBeLessThan(5);
    const each = typeOptics(p, p.fixtures!.types[0]).cd;
    // with a big enough budget every cluster is kept, so the light of all 400 fixtures is accounted for
    const all = lightSources(p, cam, 200);
    expect(all.reduce((s, x) => s + x.cd, 0)).toBeCloseTo(each * 400, 3);
    expect(all.reduce((s, x) => s + x.count, 0)).toBe(400);
  });
  it('an IES profile replaces the cone: the type uses its peak scaled to the rated lumens, and its beam and field angles', () => {
    const p = room();
    const r = parseIes(DOWNLIGHT, 'dl'); if (!r.ok) throw new Error('ies');
    expect(addIesProfile(p, r.profile).ok).toBe(true);
    const t = addFixtureType(p, { name: { en: 'IES spot' }, lumens: 2000, ies: 'dl' });
    expect(t.ok).toBe(true);
    const o = typeOptics(p, ensureFixtures(p).types[t.index!]);
    expect(o.cd).toBeCloseTo(2000, 6);                      // 1000 cd file at 1000 lm, used at 2000 lm
    expect(o.halfAngle).toBeCloseTo(r.profile.field / 2, 6);
    expect(addIesProfile(p, { ...r.profile, id: 'bad id!' }).ok).toBe(false);
  });
});
