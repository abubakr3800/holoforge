import { describe, expect, it } from 'vitest';
import { fitBox, gridSteps, panBy, screenToWorld, worldToScreen, zoomAt, type View } from './viewTransform';

const v: View = { cx: 5, cz: 3, scale: 40, width: 800, height: 600 };

describe('view transform', () => {
  it('the view centre is the middle of the screen', () => expect(worldToScreen(v, 5, 3)).toEqual([400, 300]));
  it('screen -> world is the inverse of world -> screen', () => {
    const [sx, sy] = worldToScreen(v, 7.25, -1.5);
    const [x, z] = screenToWorld(v, sx, sy);
    expect(x).toBeCloseTo(7.25, 9); expect(z).toBeCloseTo(-1.5, 9);
  });
  it('zoom keeps the point under the cursor fixed', () => {
    const before = screenToWorld(v, 650, 120);
    const after = screenToWorld(zoomAt(v, 650, 120, 1.7), 650, 120);
    expect(after[0]).toBeCloseTo(before[0], 9); expect(after[1]).toBeCloseTo(before[1], 9);
  });
  it('zoom is clamped', () => {
    expect(zoomAt(v, 0, 0, 1e9).scale).toBe(4000);
    expect(zoomAt(v, 0, 0, 1e-9).scale).toBe(2);
  });
  it('panning moves the content with the pointer', () => {
    const p = panBy(v, 40, -80);
    expect(worldToScreen(p, 5, 3)).toEqual([440, 220]);
  });
  it('fitBox centres the box and fits inside the margins', () => {
    const f = fitBox(v, { minX: 0, minZ: 0, maxX: 10, maxZ: 4 }, 50);
    expect([f.cx, f.cz]).toEqual([5, 2]);
    expect(f.scale).toBe(70);
  });
});

describe('gridSteps', () => {
  it('minor lines are >= 14 px apart; major is a whole multiple (>= 4x) of minor', () => {
    for (const scale of [2, 8, 20, 40, 150, 900, 4000]) {
      const { minor, major } = gridSteps(scale);
      expect(minor * scale).toBeGreaterThanOrEqual(14 - 1e-9);
      expect(major / minor).toBeGreaterThanOrEqual(4 - 1e-9);
      expect(Math.abs(major / minor - Math.round(major / minor))).toBeLessThan(1e-9);
    }
  });
  it('at 40 px/m: minor 0.5 m, major 2 m', () => expect(gridSteps(40)).toEqual({ minor: 0.5, major: 2 }));
});
