import { describe, expect, it } from 'vitest';
import { sideOf } from './pick';

const b = (minX: number, minZ: number, maxX: number, maxZ: number) => ({ minX, minZ, maxX, maxZ });

describe('sideOf', () => {
  const target = b(0, 0, 6, 4);
  it('picks the side the room is mostly on', () => {
    expect(sideOf(b(10, 0, 14, 3), target)).toBe('right');
    expect(sideOf(b(-9, 0, -5, 3), target)).toBe('left');
    expect(sideOf(b(1, 8, 5, 11), target)).toBe('bottom');
    expect(sideOf(b(1, -8, 5, -5), target)).toBe('top');
  });
  it('a diagonal room goes to the axis where it is relatively farther', () => {
    expect(sideOf(b(8, 3, 12, 6), target)).toBe('right');   // 1.4 of the combined half-widths sideways vs 0.7 of the half-depths down
    expect(sideOf(b(5, 6, 9, 9), target)).toBe('bottom');
  });
});
