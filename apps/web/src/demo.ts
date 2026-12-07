/** Sample plan for trying the view before the room tools exist (Step 3). It is built with the same kernel calls the tools will use. */
import { VertexIndex, createRoom, createRoomFromSize, type Plan } from '@holoforge/plan-kernel';

export function buildDemo(plan: Plan): void {
  const level = plan.levels[0].id;
  const index = new VertexIndex(plan.vertices);
  const gap = plan.wallThickness; // rooms sit one wall-thickness apart, so one wall lies between them
  createRoomFromSize(plan, index, level, 6, 4, [0, 0], { name: { en: 'Office', ar: 'مكتب' } });
  createRoomFromSize(plan, index, level, 4, 4, [6 + gap, 0], { name: { en: 'Meeting room', ar: 'غرفة اجتماعات' }, height: 2.8 });
  createRoomFromSize(plan, index, level, 10 + gap, 1.6, [0, 4 + gap], { name: { en: 'Corridor', ar: 'ممر' } });
  const top = 4 + gap + 1.6 + gap;
  createRoom(plan, index, level, { points: [[0, top], [5, top], [5, top + 2], [3, top + 2], [3, top + 4], [0, top + 4]], name: { en: 'Lobby', ar: 'ردهة' } });
}
