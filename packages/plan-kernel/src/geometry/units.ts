/** Rounds a metre value to the nearest millimetre. Dividing by 1000 (not multiplying by 0.001) gives the exact decimal, so 6.1 stays 6.1. `+ 0` turns -0 into 0. */
export function snapMm(value: number): number {
  return Math.round(value * 1000) / 1000 + 0;
}
