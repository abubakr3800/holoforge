import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Vec2 } from '../src/model';
import { bbox, centroid, ensureCCW, isSimple, pointInPolygon, signedArea } from '../src/geometry/polygon';
import { intersectionArea } from '../src/geometry/clip';
import { snapMm } from '../src/geometry/units';

const rect = (w: number, d: number, x = 0, z = 0): Vec2[] => [[x, z], [x + w, z], [x + w, z + d], [x, z + d]];
const L: Vec2[] = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];

describe('signedArea / ensureCCW', () => {
  it('counter-clockwise rectangle has positive area w*d', () => expect(signedArea(rect(6, 4))).toBe(24));
  it('clockwise rectangle is negative and ensureCCW fixes it', () => {
    const cw = [...rect(6, 4)].reverse();
    expect(signedArea(cw)).toBe(-24);
    expect(signedArea(ensureCCW(cw))).toBe(24);
  });
  it('L shape area is 12', () => expect(signedArea(L)).toBe(12));
  it('far from the origin the area is still exact', () => expect(signedArea(rect(6, 4, 1e6, 1e6))).toBeCloseTo(24, 6));
  it('property: translating or rotating never changes the area; reversing flips the sign', () => {
    const pt = fc.tuple(fc.double({ min: -500, max: 500, noNaN: true }), fc.double({ min: -500, max: 500, noNaN: true }));
    fc.assert(fc.property(fc.array(pt, { minLength: 3, maxLength: 8 }), fc.double({ min: -1000, max: 1000, noNaN: true }), fc.double({ min: 0, max: 6.28, noNaN: true }), (pts, shift, ang) => {
      const ring = pts as Vec2[];
      const a = signedArea(ring);
      const moved = ring.map(([x, z]) => [x + shift, z - shift] as Vec2);
      const turned = ring.map(([x, z]) => [x * Math.cos(ang) - z * Math.sin(ang), x * Math.sin(ang) + z * Math.cos(ang)] as Vec2);
      const tol = 1e-6 * (1 + Math.abs(a));
      expect(Math.abs(signedArea(moved) - a)).toBeLessThan(tol + 1e-6 * 1e6 * 1e-3);
      expect(Math.abs(signedArea(turned) - a)).toBeLessThan(tol);
      expect(signedArea([...ring].reverse())).toBeCloseTo(-a, 6);
      expect(signedArea(ensureCCW(ring))).toBeGreaterThanOrEqual(-1e-9);
    }));
  });
});

describe('isSimple', () => {
  it('accepts a rectangle and an L', () => { expect(isSimple(rect(3, 3))).toBe(true); expect(isSimple(L)).toBe(true); });
  it('rejects a bow-tie', () => expect(isSimple([[0, 0], [4, 4], [4, 0], [0, 4]])).toBe(false));
  it('rejects a ring that folds back on itself', () => expect(isSimple([[0, 0], [4, 0], [2, 0], [2, 3]])).toBe(false));
  it('rejects a ring that touches itself', () => expect(isSimple([[0, 0], [4, 0], [4, 4], [2, 0], [0, 4]])).toBe(false));
  it('rejects fewer than 3 points', () => expect(isSimple([[0, 0], [1, 1]])).toBe(false));
});

describe('pointInPolygon / bbox / centroid', () => {
  it('inside, outside and boundary', () => {
    expect(pointInPolygon([1, 1], rect(3, 3))).toBe(true);
    expect(pointInPolygon([5, 1], rect(3, 3))).toBe(false);
    expect(pointInPolygon([3, 1], rect(3, 3))).toBe(true);
  });
  it('the notch of an L is outside', () => { expect(pointInPolygon([3, 3], L)).toBe(false); expect(pointInPolygon([1, 3], L)).toBe(true); });
  it('bbox and centroid of a rectangle', () => {
    expect(bbox(rect(6, 4, 1, 2))).toEqual({ minX: 1, minZ: 2, maxX: 7, maxZ: 6 });
    expect(centroid(rect(6, 4, 1, 2))).toEqual([4, 4]);
  });
  it('centroid of an L is the area-weighted mean of its two rectangles', () => {
    // 4x2 bar (area 8, centre 2,1) + 2x2 block (area 4, centre 1,3): (8*2+4*1)/12 = (8*1+4*3)/12 = 5/3
    const [cx, cz] = centroid(L);
    expect(cx).toBeCloseTo(5 / 3, 9); expect(cz).toBeCloseTo(5 / 3, 9);
  });
});

describe('intersectionArea (Clipper2)', () => {
  it('overlapping rectangles share 2x2', () => expect(intersectionArea(rect(4, 4), rect(4, 4, 2, 2))).toBeCloseTo(4, 6));
  it('touching rectangles share nothing', () => expect(intersectionArea(rect(4, 4), rect(4, 4, 4, 0))).toBe(0));
  it('works with a concave room', () => expect(intersectionArea(L, rect(4, 4))).toBeCloseTo(12, 6));
});

describe('snapMm', () => {
  it('rounds to a millimetre and never returns -0', () => {
    expect(snapMm(1.23456)).toBeCloseTo(1.235, 9);
    expect(Object.is(snapMm(-0.0001), 0)).toBe(true);
  });
});

describe('snapMm stays exact', () => {
  it('no floating-point noise after arithmetic', () => {
    expect(snapMm(6 + 0.1)).toBe(6.1);
    expect(snapMm(0.1 + 0.2)).toBe(0.3);
    expect(snapMm(4.2 + 2)).toBe(6.2);
  });
});
