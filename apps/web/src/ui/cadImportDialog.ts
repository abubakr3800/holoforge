/** Asks which unit the drawing is in (a select, with the resulting size shown live) and whether to build rooms from it. */
import { openDialog } from './modal';
import { h } from './dom';

const UNITS: [number, string, string][] = [
  [0.001, 'Millimetres (mm)', 'مليمتر (mm)'],
  [0.01, 'Centimetres (cm)', 'سنتيمتر (cm)'],
  [1, 'Metres (m)', 'متر (m)'],
  [0.0254, 'Inches (in)', 'بوصة (in)'],
  [0.3048, 'Feet (ft)', 'قدم (ft)'],
];

export interface CadImportChoice { unit: number; rooms: boolean; minArea: number; center: boolean }

const MIN_AREAS = [1.5, 3, 5, 10];

/** `w` and `d` are the drawing's width and depth in drawing units; `guess` is metres per unit. */
export function cadImportDialog(fileName: string, w: number, d: number, guess: number): Promise<CadImportChoice | null> {
  const ar = document.documentElement.lang === 'ar';
  return openDialog<CadImportChoice | null>((close) => {
    const best = UNITS.reduce((a, b) => (Math.abs(Math.log(b[0] / guess)) < Math.abs(Math.log(a[0] / guess)) ? b : a));
    const sel = h('select', { class: 'select', style: 'width: 100%; padding: 8px', 'aria-label': ar ? 'وحدة الرسم' : 'Drawing unit' },
      ...UNITS.map(([v, en, a]) => h('option', { value: String(v), selected: v === best[0] }, ar ? a : en))) as HTMLSelectElement;
    const size = h('p', { style: 'margin: 8px 0 0; color: var(--dim)' });
    const show = () => {
      const k = Number(sel.value), W = w * k, D = d * k;
      const odd = Math.max(W, D) > 500 || Math.max(W, D) < 3;
      size.textContent = `${ar ? 'المقاس بعد الاستيراد' : 'Size after import'}: ${W.toFixed(1)} × ${D.toFixed(1)} m${odd ? (ar ? ' (غالبًا الوحدة غلط)' : ' (unit is probably wrong)') : ''}`;
      size.style.color = odd ? 'var(--c-red)' : 'var(--dim)';
    };
    sel.addEventListener('change', show); show();
    const rooms = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
    const area = h('select', { class: 'select', style: 'width: 100%; padding: 8px', 'aria-label': ar ? 'أصغر غرفة' : 'Smallest room' },
      ...MIN_AREAS.map((v, i) => h('option', { value: String(v), selected: i === 0 }, i === 0 ? (ar ? `كل الغرف المقفولة (من ${v} م²)` : `Every closed room (from ${v} m²)`) : (ar ? `من ${v} م² فما فوق` : `${v} m² and bigger`)))) as HTMLSelectElement;
    const centre = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
    const lock = () => { area.disabled = !rooms.checked; centre.disabled = !rooms.checked; };
    rooms.addEventListener('change', lock);
    queueMicrotask(() => sel.focus());
    return [
      h('h2', { class: 'subhead' }, ar ? 'استيراد رسمة CAD' : 'Import CAD drawing'),
      h('p', { style: 'margin: 0 0 12px; word-break: break-all' }, fileName),
      h('label', { class: 'field' }, h('span', { class: 'field__label' }, ar ? 'وحدة الرسم' : 'Drawing unit'), sel),
      size,
      h('label', { style: 'display: flex; gap: 8px; align-items: center; margin-top: 14px; cursor: pointer' }, rooms,
        ar ? 'اكتشف الغرف والأبواب من كل الـ layers' : 'Detect rooms and doors from all layers'),
      h('label', { class: 'field', style: 'margin-top: 12px' }, h('span', { class: 'field__label' }, ar ? 'أصغر غرفة تتحسب' : 'Smallest room to keep'), area),
      h('label', { style: 'display: flex; gap: 8px; align-items: center; margin-top: 12px; cursor: pointer' }, centre,
        ar ? 'حط الغرف في سنتر الرسم (0 , 0)' : 'Centre the rooms on the origin (0, 0)'),
      h('div', { class: 'btn-row modal__actions' },
        h('button', { class: 'btn', onclick: () => close(null) }, ar ? 'إلغاء' : 'Cancel'),
        h('button', { class: 'btn btn--primary', onclick: () => close({ unit: Number(sel.value), rooms: rooms.checked, minArea: Number(area.value), center: centre.checked }) }, ar ? 'استيراد' : 'Import')),
    ];
  }, null);
}
