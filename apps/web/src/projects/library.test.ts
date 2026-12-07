import { describe, expect, it, vi } from 'vitest';
import { VertexIndex, createEmptyPlan, createRoomFromSize } from '@holoforge/plan-kernel';
import { Library, MemoryBackend, StaleError } from './library';
import { Autosave } from './autosave';
import { summarize } from './summary';

let tick = 1000;
const lib = () => new Library(new MemoryBackend(), () => (tick += 1000), (() => { let n = 0; return () => `p${++n}`; })());
const withRooms = () => { const p = createEmptyPlan(); const i = new VertexIndex(p.vertices); createRoomFromSize(p, i, 'L0', 6, 4); createRoomFromSize(p, i, 'L0', 3, 3, [6.2, 0]); return p; };

describe('summarize', () => {
  it('counts rooms, area and levels', () => expect(summarize(withRooms())).toEqual({ rooms: 2, area: 33, levels: 1 }));
  it('an empty plan', () => expect(summarize(createEmptyPlan())).toEqual({ rooms: 0, area: 0, levels: 1 }));
});

describe('Library', () => {
  it('creates, lists (recent first) and opens a project', async () => {
    const l = lib();
    const a = await l.create('Alpha'), b = await l.create('Beta', withRooms());
    expect((await l.list()).map((m) => m.name)).toEqual(['Beta', 'Alpha']);
    expect(b).toMatchObject({ rooms: 2, area: 33 });
    expect((await l.get(a.id))?.plan.schema).toBe('holoforge.environment/1');
    expect(await l.get('nope')).toBeUndefined();
  });
  it('list returns light meta only (no plan)', async () => {
    const l = lib(); await l.create('A', withRooms());
    expect('plan' in (await l.list())[0]).toBe(false);
  });
  it('sorts by name (numbers in order) and filters by search text', async () => {
    const l = lib();
    for (const n of ['Villa 10', 'villa 2', 'Aura Mall']) await l.create(n);
    expect((await l.list('name')).map((m) => m.name)).toEqual(['Aura Mall', 'villa 2', 'Villa 10']);
    expect((await l.list('recent', 'VILLA')).length).toBe(2);
  });
  it('save keeps the creation date, refreshes the summary and the edit date, keeps the old thumbnail unless a new one is given', async () => {
    const l = lib(); const a = await l.create('A', createEmptyPlan(), 'data:image/png;base64,AAA');
    const saved = await l.save(a.id, { name: ' Renamed ', plan: withRooms() });
    expect(saved).toMatchObject({ name: 'Renamed', rooms: 2, createdAt: a.createdAt, thumb: 'data:image/png;base64,AAA', revision: 2 });
    expect(saved!.updatedAt).toBeGreaterThan(a.updatedAt);
    expect(await l.save('missing', { name: 'x', plan: createEmptyPlan() })).toBeUndefined();
  });
  it('rename, duplicate and remove', async () => {
    const l = lib(); const a = await l.create('A', withRooms());
    expect(await l.rename(a.id, ' B ')).toBe(true); expect(await l.rename(a.id, '   ')).toBe(false);
    const copy = await l.duplicate(a.id, 'B (copy)');
    expect(copy).toMatchObject({ name: 'B (copy)', rooms: 2 }); expect(copy!.id).not.toBe(a.id);
    copy!.plan.wallThickness = 0.5; // changing the copy must not change the original
    expect((await l.get(a.id))!.plan.wallThickness).toBe(0.2);
    await l.remove(a.id);
    expect((await l.list()).map((m) => m.id)).toEqual([copy!.id]);
  });
});

describe('Autosave', () => {
  const setup = async () => {
    vi.useFakeTimers();
    const l = lib(); const rec = await l.create('A');
    let plan = createEmptyPlan(); let name = 'A'; const states: string[] = [];
    const a = new Autosave(l, rec.id, () => ({ name, plan }), (s) => states.push(s));
    return { l, rec, a, states, set: (p: typeof plan, n = name) => { plan = p; name = n; } };
  };
  it('waits for a pause, then saves once', async () => {
    const { l, rec, a, states, set } = await setup();
    set(withRooms()); a.touch(); a.touch(); a.touch();
    expect((await l.get(rec.id))!.rooms).toBe(0);
    await vi.advanceTimersByTimeAsync(900);
    expect((await l.get(rec.id))!.rooms).toBe(2);
    expect(states).toEqual(['unsaved', 'saving', 'saved']);
    vi.useRealTimers();
  });
  it('flush saves immediately and a change during a save is saved right after', async () => {
    const { l, rec, a, set } = await setup();
    set(withRooms()); a.touch();
    const first = a.flush();
    const p2 = withRooms(); p2.wallThickness = 0.4; set(p2, 'Second'); a.touch();
    await first; await a.flush();
    const r = (await l.get(rec.id))!;
    expect([r.name, r.plan.wallThickness]).toEqual(['Second', 0.4]);
    expect(a.state).toBe('saved');
    vi.useRealTimers();
  });
  it('a failing save reports an error and keeps the change to retry', async () => {
    const { l, a, set } = await setup();
    const real = l.save.bind(l); let fail = true;
    l.save = (async (...args: Parameters<typeof l.save>) => { if (fail) throw new Error('disk'); return real(...args); }) as typeof l.save;
    set(withRooms()); a.touch(); await a.flush();
    expect(a.state).toBe('error');
    fail = false; await a.flush();
    expect(a.state).toBe('saved');
    vi.useRealTimers();
  });
});

describe('Autosave and the server revision check', () => {
  it('passes the revision it knows, and reports a conflict instead of overwriting', async () => {
    vi.useFakeTimers();
    const l = lib(); const rec = await l.create('A');
    const seen: number[] = [];
    let stale = true;
    const fake: typeof l.save = async (id, content, base) => {
      seen.push(base ?? -1);
      if (stale) throw new StaleError({ revision: 7, name: 'Theirs' });
      return { ...rec, ...content, revision: (base ?? 0) + 1 } as never;
    };
    l.save = fake;
    const conflicts: unknown[] = []; const states: string[] = [];
    const a = new Autosave(l, rec.id, () => ({ name: 'A', plan: withRooms() }), (s) => states.push(s), () => undefined, 800, 3, (c) => conflicts.push(c));
    a.touch(); await a.flush();
    expect(seen).toEqual([3]); expect(a.state).toBe('conflict'); expect(conflicts).toEqual([{ revision: 7, name: 'Theirs' }]);
    stale = false;
    await a.keepMine(7);
    expect(seen).toEqual([3, 7]); expect(a.state).toBe('saved'); expect(a.base).toBe(8);
    vi.useRealTimers();
  });
  it('adopting their version drops our unsaved change', async () => {
    vi.useFakeTimers();
    const l = lib(); const rec = await l.create('A'); const a = new Autosave(l, rec.id, () => ({ name: 'A', plan: withRooms() }), () => undefined, () => undefined, 800, 1);
    a.touch(); a.adopt(5);
    await vi.advanceTimersByTimeAsync(2000);
    expect((await l.get(rec.id))!.rooms).toBe(0); expect(a.base).toBe(5); expect(a.state).toBe('saved');
    vi.useRealTimers();
  });
});
