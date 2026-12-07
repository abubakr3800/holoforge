/**
 * Aura lab: the building's fixed footprint, its default dimensions and its floor levels.
 * No imports on purpose: the importer, the model and the 2D view all read this file.
 *
 * The lab building is 44 x 26 m (street side at +z) with a rounded front-left corner of radius 3.5 m.
 * Floors, as the lab's code builds them: ground floor 0 .. gh, first floor gh .. gh + 2.8·sv,
 * second floor up to the roof (gh + hu), where sv = hu / 6.97 scales the upper floors with the facade height.
 */
export const W = 44, D = 26, R = 3.5;

/** The lab's own default dimension values (its `P` table). Keys are the same as in the project file's `dim`. */
export const DEFAULT_DIM: Readonly<Record<string, number>> = {
  gh: 5.2, hu: 6.97, stT: 0.3, tile: 3, stW: 0.97, glT: 0.08, colW: 0.3, colD: 0.4, mulW: 0.06, hdrH: 0.9, parH: 0.9,
  cW: 0.7, cD: 0.9, pW: 6, pD: 2.4, pT: 1.1, pH: 0.1, sgH: 0.75, sgY: 3, acS: 1, acY: 4.2, ledH: 0.06, glH: 1.9,
  shD: 5.8, mzY: 3, mzD: 6.5, inL: 2.8,
};

/** The project file's `dim` block over the defaults: any missing or non-numeric value falls back to the lab default. */
export function dimOf(raw: unknown): Record<string, number> {
  const out: Record<string, number> = { ...DEFAULT_DIM };
  const dim = raw && typeof raw === 'object' ? (raw as { dim?: unknown }).dim : undefined;
  if (dim && typeof dim === 'object') {
    for (const k of Object.keys(DEFAULT_DIM)) {
      const v = (dim as Record<string, unknown>)[k];
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

export interface Band { id: string; en: string; ar: string; y0: number; y1: number }

/** The three floors as height bands (metres above the ground). They become the plan's levels L0, L1, L2. */
export function levelBands(dim: Readonly<Record<string, number>>): Band[] {
  const gh = Math.max(dim.gh, 1), hu = Math.max(dim.hu, 1);
  const mid = gh + (2.8 * hu) / 6.97, top = gh + hu;
  return [
    { id: 'L0', en: 'Ground', ar: 'الأرضي', y0: 0, y1: gh },
    { id: 'L1', en: 'Level 1', ar: 'الدور الأول', y0: gh, y1: mid },
    { id: 'L2', en: 'Level 2', ar: 'الدور الثاني', y0: mid, y1: top },
  ];
}

/** Which band a height falls in; below the ground counts as ground, above the roof as the top floor. */
export function bandIndex(bands: readonly Band[], y: number): number {
  for (let i = 0; i < bands.length - 1; i++) if (y < bands[i].y1) return i;
  return bands.length - 1;
}
