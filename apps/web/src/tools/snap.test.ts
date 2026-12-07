import { describe, expect, it } from 'vitest';
import { snapPoint } from './snap';

const base = { vertices: [[4, 3]] as [number, number][], scale: 50, step: 0.25, enabled: true };

describe('snapPoint', () => {
  it('snaps to the grid', () => expect(snapPoint([1.13, 2.4], base)).toEqual({ x: 1.25, z: 2.5, kind: 'grid' }));
  it('prefers a corner within 10 px (0.2 m at 50 px/m) over the grid', () => expect(snapPoint([4.1, 3.12], base)).toEqual({ x: 4, z: 3, kind: 'vertex' }));
  it('ignores a corner that is farther than 10 px', () => expect(snapPoint([4.3, 3], base).kind).toBe('grid'));
  it('the radius shrinks in metres when zoomed in', () => expect(snapPoint([4.1, 3], { ...base, scale: 500 }).kind).toBe('grid'));
  it('free movement keeps millimetres', () => expect(snapPoint([1.1234, 2.0006], { ...base, enabled: false })).toEqual({ x: 1.123, z: 2.001, kind: 'free' }));
  it('Shift locks to 45 degrees and rounds the length to the grid', () => {
    expect(snapPoint([3.1, 0.4], { ...base, from: [0, 0], constrain: true })).toEqual({ x: 3.25, z: 0, kind: 'grid' });
    const d = snapPoint([2.1, 1.9], { ...base, from: [0, 0], constrain: true });
    expect(d.x).toBeCloseTo(d.z, 9);
  });
});
