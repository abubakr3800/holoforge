import type { Vec2 } from '@holoforge/plan-kernel';
import type { ToolId } from '../state/store';
import type { Snapped } from './snap';

/** What a tool wants drawn on top of the plan while it is active. */
export interface Overlay {
  polys: { pts: Vec2[]; closed: boolean; tone: 'ghost' | 'bad' }[];
  dots: Vec2[];
  marker: Snapped | null;
  labels: { at: Vec2; text: string }[];
}
export const emptyOverlay = (): Overlay => ({ polys: [], dots: [], marker: null, labels: [] });

export interface Tool {
  readonly id: Exclude<ToolId, 'select'>;
  overlay(): Overlay;
  move(p: Snapped): void;
  click(p: Snapped): void;
  /** Returns true when the key was used. Escape returns false once there is nothing left to cancel, which leaves the tool. */
  key(e: KeyboardEvent): boolean;
  /** Where Shift measures its 45 degree lock from, if anywhere. */
  anchor(): Vec2 | undefined;
  /** Extra points the cursor may snap to (the corners drawn so far). */
  snapPoints(): Vec2[];
  /** The panel shown in the top corner of the canvas. */
  card(): HTMLElement;
  dispose(): void;
}
