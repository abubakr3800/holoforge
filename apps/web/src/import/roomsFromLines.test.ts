import { expect, test } from 'vitest';
import { roomsFromLines } from './roomsFromLines';
const rect = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y, x + w, y + h, x + w, y + h, x, y + h, x, y + h, x, y];
test('two rooms sharing a double-line wall with a door gap', () => {
  const s = [...rect(0, 0, 8.6, 3.4), ...rect(0.2, 0.2, 8.2, 3).slice(0, 0),
    0.2, 0.2, 8.4, 0.2, 8.4, 0.2, 8.4, 3.2, 8.4, 3.2, 0.2, 3.2, 0.2, 3.2, 0.2, 0.2,
    4.2, 0.2, 4.2, 1, 4.4, 0.2, 4.4, 1, 4.2, 1.9, 4.2, 3.2, 4.4, 1.9, 4.4, 3.2, 4.2, 1, 4.4, 1, 4.2, 1.9, 4.4, 1.9];
  expect(roomsFromLines(s)).toHaveLength(2);
});

const seg = (a: number, b: number, c: number, d: number) => [a, b, c, d];
/** A rectangle drawn with lines that stop `g` short of every corner (sloppy CAD). */
const rectG = (x: number, y: number, w: number, h: number, g = 0) => [...seg(x + g, y, x + w - g, y), ...seg(x + w, y + g, x + w, y + h - g), ...seg(x + w - g, y + h, x + g, y + h), ...seg(x, y + h - g, x, y + g)];
const area = (r: number[][]) => Math.abs(r.reduce((t, p, i) => { const q = r[(i + 1) % r.length]!; return t + p[0]! * q[1]! - q[0]! * p[1]!; }, 0)) / 2;

test.each([0, 0.06, 0.1, 0.15, 0.2])('walls that stop %f m short of the corner still make exact rooms', (g) => {
  const rooms = roomsFromLines([...rectG(0, 0, 4, 3, g), ...rectG(4, 0, 4, 3, g), ...rectG(0, 3, 8, 3, g)]);
  expect(rooms.map((r) => +area(r).toFixed(1)).sort((a, b) => a - b)).toEqual([12, 12, 24]);
  expect(rooms.every((r) => r.length === 4)).toBe(true);
});

test('a gap bigger than the limit stays open', () => {
  expect(roomsFromLines(rectG(0, 0, 4, 3, 0.4))).toHaveLength(0);
});

test('a slanted wall is one straight edge, not a staircase, and the area is right', () => {
  const a = Math.PI / 6, dx = 6 * Math.cos(a), dy = 6 * Math.sin(a);
  const rooms = roomsFromLines([...seg(0, 0, 6, 0), ...seg(6, 0, 6 + dx, dy), ...seg(6 + dx, dy, 0, dy), ...seg(0, dy, 0, 0)]);
  expect(rooms).toHaveLength(1);
  expect(rooms[0]!.length).toBeLessThanOrEqual(5);
  expect(area(rooms[0]!)).toBeCloseTo((6 + 6 + dx) / 2 * dy, 0);
});

test('minArea drops small rooms', () => {
  const s = [...rectG(0, 0, 4, 3), ...rectG(4, 0, 1.5, 1.5)];
  expect(roomsFromLines(s)).toHaveLength(2);
  expect(roomsFromLines(s, { minArea: 3 })).toHaveLength(1);
});
