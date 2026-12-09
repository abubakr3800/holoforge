import { describe, expect, it } from 'vitest';
import { VertexIndex, createRoomFromSize } from '@holoforge/plan-kernel';
import { Store } from './store';

// localStorage does not exist in node: the store treats that as "no saved preferences".
(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: () => null, setItem: () => undefined };

const addRoom = (s: Store, w: number, d: number) => s.edit((p) => { createRoomFromSize(p, new VertexIndex(p.vertices), 'L0', w, d); });

describe('store history', () => {
  it('undo and redo walk back and forth, and counts follow', () => {
    const s = new Store();
    addRoom(s, 4, 3);
    expect(s.state.plan.levels[0].rooms).toHaveLength(1);
    expect([s.state.undoCount, s.state.redoCount]).toEqual([1, 0]);
    s.undo();
    expect(s.state.plan.levels[0].rooms).toHaveLength(0);
    expect(Object.keys(s.state.plan.vertices)).toHaveLength(0);
    expect([s.state.undoCount, s.state.redoCount]).toEqual([0, 1]);
    s.redo();
    expect(s.state.plan.levels[0].rooms).toHaveLength(1);
    expect(s.state.plan.vertices.v3).toEqual([4, 3]);
  });
  it('a new edit clears redo; an edit that changes nothing is not recorded', () => {
    const s = new Store();
    addRoom(s, 4, 3); s.undo();
    s.edit(() => undefined);
    expect(s.state.redoCount).toBe(1);
    addRoom(s, 2, 2);
    expect(s.state.redoCount).toBe(0);
  });
  it('undo drops a selection that no longer exists', () => {
    const s = new Store();
    addRoom(s, 4, 3);
    s.set({ selection: ['r1'] });
    s.undo();
    expect(s.state.selection).toEqual([]);
  });
  it('load clears history', () => {
    const s = new Store();
    addRoom(s, 4, 3);
    s.load(s.state.plan);
    expect([s.state.undoCount, s.state.redoCount]).toEqual([0, 0]);
  });
});

describe('selection after edits', () => {
  it('keeps a selected fixture while it exists and drops it when it is deleted', async () => {
    const { addFixture, removeFixtures } = await import('@holoforge/plan-kernel');
    const store = new Store();
    let id = 0;
    store.edit((p) => { id = addFixture(p, { type: 0, level: 0, x: 1, z: 1 }).id!; });
    store.set({ selection: [`fx:${id}`] });
    store.edit((p) => { p.wallThickness = 0.3; });
    expect(store.state.selection).toEqual([`fx:${id}`]);
    store.undo();
    expect(store.state.selection).toEqual([`fx:${id}`]);
    store.edit((p) => { removeFixtures(p, [id]); });
    expect(store.state.selection).toEqual([]);
  });
});
