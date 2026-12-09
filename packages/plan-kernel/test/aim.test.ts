import { describe, expect, it } from 'vitest';
import { fixtureAim, panTiltFromAim } from '../src';

const row = (pan: number, tilt: number) => [1, 0, 0, 0, 0, 0, 2, pan, tilt, 0xffffff, 1, 1, 0];

describe('panTiltFromAim', () => {
  it('is the inverse of fixtureAim', () => {
    for (const [pan, tilt] of [[0, 0], [30, 25], [-120, 80], [179, 150], [90, 90], [-45, 180]]) {
      const back = panTiltFromAim(fixtureAim(row(pan, tilt)), 0);
      const again = fixtureAim(row(back.pan, back.tilt));
      const want = fixtureAim(row(pan, tilt));
      for (let i = 0; i < 3; i++) expect(again[i]).toBeCloseTo(want[i], 3);
    }
  });
  it('keeps the current pan when pointing straight down or up', () => {
    expect(panTiltFromAim([0, -1, 0], 37)).toEqual({ pan: 37, tilt: 0 });
    expect(panTiltFromAim([0, 1, 0], -20)).toEqual({ pan: -20, tilt: 180 });
  });
  it('accepts a vector that is not unit length and never returns -0', () => {
    expect(panTiltFromAim([0, -5, 0])).toEqual({ pan: 0, tilt: 0 });
    expect(Object.is(panTiltFromAim([3, 0, 0]).pan, -0)).toBe(false);
    expect(panTiltFromAim([3, 0, 0])).toEqual({ pan: 0, tilt: 90 });
  });
});
