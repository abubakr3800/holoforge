/**
 * Length units for typing and showing values. The plan always stores metres; a unit only changes
 * how a number is written and read (plan section 6.3: typed input rounds to 1 mm, shown in cm or mm).
 */
export type Unit = 'm' | 'cm' | 'mm';
export const UNITS: readonly Unit[] = ['m', 'cm', 'mm'];
const FACTOR: Record<Unit, number> = { m: 1, cm: 100, mm: 1000 };
const DECIMALS: Record<Unit, number> = { m: 3, cm: 1, mm: 0 };

/** 3.2 m -> "3.2" (m), "320" (cm), "3200" (mm). Trailing zeros are removed. */
export function formatLength(metres: number, unit: Unit): string {
  const v = metres * FACTOR[unit];
  return String(Number(v.toFixed(DECIMALS[unit])));
}

/** Same as formatLength plus the unit name, for labels: "3.2 m". */
export const formatWithUnit = (metres: number, unit: Unit): string => `${formatLength(metres, unit)} ${unit}`;

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * Reads what the person typed. Accepts Arabic-Indic digits, a comma or Arabic comma as the decimal
 * mark, and a unit suffix that overrides the field unit ("30 cm" in a metre field is 0.3).
 * Returns metres rounded to 1 mm, or null when the text is not a number.
 */
export function parseLength(text: string, fieldUnit: Unit): number | null {
  const latin = text.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))).replace(/[,٫]/g, '.').trim().toLowerCase();
  const m = /^(-?\d*\.?\d+)\s*(mm|cm|m)?$/.exec(latin);
  if (!m) return null;
  const unit = (m[2] as Unit | undefined) ?? fieldUnit;
  return Math.round((Number(m[1]) / FACTOR[unit]) * 1000) / 1000 + 0;
}
