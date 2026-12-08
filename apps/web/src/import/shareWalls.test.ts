import { expect, test } from 'vitest';
import { shareWalls } from './shareWalls';
test('two rooms 25 cm apart end up exactly 10 cm apart', () => {
  const [a, b] = shareWalls([[[0, 0], [4, 0], [4, 3], [0, 3]], [[4.25, 0], [8, 0], [8, 3], [4.25, 3]]], 0.1);
  expect(b![0]![0] - a![1]![0]).toBeCloseTo(0.1);
  expect(a![0]![0]).toBe(0);
});
