/**
 * Camera maths for the 2D plan, with no three.js: just numbers, so it is easy to test.
 * World = plan metres [x, z]. Screen = CSS pixels from the top-left of the canvas.
 * Screen y grows downward and plan z grows downward too (a top-down view), so z maps straight to y.
 */
export interface View { cx: number; cz: number; scale: number; width: number; height: number }
export interface Box { minX: number; minZ: number; maxX: number; maxZ: number }

export const MIN_SCALE = 2;      // pixels per metre when fully zoomed out
export const MAX_SCALE = 4000;   // pixels per metre when fully zoomed in

export const worldToScreen = (v: View, x: number, z: number): [number, number] =>
  [v.width / 2 + (x - v.cx) * v.scale, v.height / 2 + (z - v.cz) * v.scale];

export const screenToWorld = (v: View, sx: number, sy: number): [number, number] =>
  [v.cx + (sx - v.width / 2) / v.scale, v.cz + (sy - v.height / 2) / v.scale];

/** Zooms by `factor` keeping the world point under (sx, sy) fixed on screen, so zoom follows the cursor. */
export function zoomAt(v: View, sx: number, sy: number, factor: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * factor));
  const [wx, wz] = screenToWorld(v, sx, sy);
  return { ...v, scale, cx: wx - (sx - v.width / 2) / scale, cz: wz - (sy - v.height / 2) / scale };
}

/** Moves the view so the content follows the pointer by (dx, dy) pixels. */
export const panBy = (v: View, dx: number, dy: number): View => ({ ...v, cx: v.cx - dx / v.scale, cz: v.cz - dy / v.scale });

/** View that fits a box (metres) inside the canvas with `padPx` of margin. */
export function fitBox(v: View, box: Box, padPx = 48): View {
  const w = Math.max(box.maxX - box.minX, 0.5), d = Math.max(box.maxZ - box.minZ, 0.5);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min((v.width - 2 * padPx) / w, (v.height - 2 * padPx) / d)));
  return { ...v, scale, cx: (box.minX + box.maxX) / 2, cz: (box.minZ + box.maxZ) / 2 };
}

const STEPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 25, 50, 100];

/**
 * Grid spacing for the current zoom. Minor = the smallest nice step at least 14 px wide on screen.
 * Major = the first nice step at least 4x the minor one that is an exact multiple of it,
 * so major lines always land on minor lines and on round numbers.
 */
export function gridSteps(scale: number): { minor: number; major: number } {
  const minor = STEPS.find((s) => s * scale >= 14) ?? STEPS[STEPS.length - 1];
  const major = STEPS.find((s) => s >= minor * 4 - 1e-9 && Math.abs(s / minor - Math.round(s / minor)) < 1e-9) ?? minor * 5;
  return { minor, major };
}
