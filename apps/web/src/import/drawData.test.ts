import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { drawDataToDxf } from './drawData';
import { bounds, parseDxf, toUnderlay } from './dxf';
import { roomsFromLines } from './roomsFromLines';
import { wallLines } from './wallLines';

const rooms = (text: string) => {
  const { segs, layers, arcs, arcSegs, unit } = parseDxf(text);
  const [x0, y0, x1, y1] = bounds(segs), u = toUnderlay(segs, unit);
  const pt = (i: number): [number, number] => [(arcs[i]! - (x0 + x1) / 2) * unit, (arcs[i + 1]! - (y0 + y1) / 2) * unit];
  const sw = Array.from({ length: arcs.length / 6 }, (_, i) => ({ hinge: pt(i * 6), ends: [pt(i * 6 + 2), pt(i * 6 + 4)] as [[number, number], [number, number]], first: arcSegs[i * 2]!, end: arcSegs[i * 2 + 1]! }));
  return { r: roomsFromLines(wallLines(u.data, layers, sw)), x0, x1, sw };
};

test('mirrored block from cad-analyzer lands where ODA puts it', () => {
  const oda = rooms(readFileSync(new URL('./mirror.dxf', import.meta.url), 'utf8'));
  const api = rooms(drawDataToDxf(JSON.parse(readFileSync(new URL('./mirror.json', import.meta.url), 'utf8'))));
  expect(api.x0).toBeCloseTo(oda.x0, 0); expect(api.x1).toBeCloseTo(oda.x1, 0);
  expect(oda.r).toHaveLength(2); expect(api.r).toEqual(oda.r);
  expect(api.sw[0]!.hinge[0]).toBeCloseTo(oda.sw[0]!.hinge[0], 3);
});
