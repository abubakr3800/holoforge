/**
 * Form fields. Every length field shows the value in the chosen unit, accepts typed text
 * (digits in either script, a unit suffix, comma decimals), checks the allowed range, and only then
 * commits metres to the store. A wrong entry is explained next to the field and then reverts.
 */
import { t } from '../i18n';
import { formatLength, formatWithUnit, parseLength, type Unit } from '../units';
import { h } from './dom';

export interface LengthFieldOptions {
  label: string;
  valueM: number;
  unit: Unit;
  min: number;
  max: number;
  /** Return a message to refuse the value (shown to the person), or nothing to accept it. */
  validate?: (m: number) => string | undefined;
  onCommit: (m: number) => void;
}

export function lengthField(o: LengthFieldOptions): HTMLElement {
  const input = h('input', { type: 'text', inputmode: 'decimal', value: formatLength(o.valueM, o.unit), autocomplete: 'off', spellcheck: 'false', dir: 'ltr' });
  const msg = h('span', { class: 'field__msg', role: 'alert' });
  const revert = () => { input.value = formatLength(o.valueM, o.unit); input.removeAttribute('aria-invalid'); msg.textContent = ''; };
  const fail = (text: string) => { input.setAttribute('aria-invalid', 'true'); msg.textContent = text; };

  const commit = () => {
    const m = parseLength(input.value, o.unit);
    if (m === null) return fail(t('builder.inspector.invalid'));
    if (m < o.min - 1e-9 || m > o.max + 1e-9) return fail(t('builder.inspector.range', { min: formatWithUnit(o.min, o.unit), max: formatWithUnit(o.max, o.unit) }));
    const refused = o.validate?.(m);
    if (refused) return fail(refused);
    if (m !== o.valueM) { o.valueM = m; o.onCommit(m); } else revert();
  };
  input.addEventListener('change', commit);
  input.addEventListener('blur', () => { if (input.getAttribute('aria-invalid')) revert(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit();
    else if (e.key === 'Escape') { revert(); input.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = (e.shiftKey ? 0.1 : e.altKey ? 0.001 : 0.01) * (e.key === 'ArrowUp' ? 1 : -1);
      const cur = parseLength(input.value, o.unit) ?? o.valueM;
      input.value = formatLength(Math.round((cur + step) * 1000) / 1000, o.unit);
      commit();
    }
  });
  return h('label', { class: 'field' }, h('span', { class: 'field__label' }, o.label), h('span', { class: 'field__box' }, input, h('span', { class: 'field__unit' }, o.unit)), msg);
}

export function textField(label: string, value: string, onCommit: (v: string) => void, dir: 'ltr' | 'rtl' | 'auto' = 'auto'): HTMLElement {
  const input = h('input', { type: 'text', value, dir, autocomplete: 'off' });
  input.addEventListener('change', () => onCommit(input.value.trim()));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  return h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), h('span', { class: 'field__box' }, input));
}

export function readout(label: string, value: string): HTMLElement {
  return h('div', { class: 'readout' }, h('span', { class: 'field__label' }, label), h('span', { class: 'readout__value', dir: 'ltr' }, value));
}

export function selectField(label: string, options: readonly (readonly [string, string])[], value: string, onChange: (v: string) => void): HTMLElement {
  const sel = h('select', { class: 'select' }, ...options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
  sel.addEventListener('change', () => onChange(sel.value));
  return h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), sel);
}

/** A plain number (not a length) with a unit label, such as 3.2 m/s. Same behaviour as lengthField: range check, reason on a wrong entry, reverts. */
export function numberField(o: { label: string; value: number; unit: string; min: number; max: number; validate?: (v: number) => string | undefined; onCommit: (v: number) => void }): HTMLElement {
  const input = h('input', { type: 'text', inputmode: 'decimal', value: String(o.value), autocomplete: 'off', dir: 'ltr' });
  const msg = h('span', { class: 'field__msg', role: 'alert' });
  const revert = () => { input.value = String(o.value); input.removeAttribute('aria-invalid'); msg.textContent = ''; };
  const fail = (text: string) => { input.setAttribute('aria-invalid', 'true'); msg.textContent = text; };
  const commit = () => {
    const v = parseLength(input.value, 'm'); // same digit and comma handling as lengths
    if (v === null) return fail(t('builder.inspector.invalid'));
    if (v < o.min - 1e-9 || v > o.max + 1e-9) return fail(t('builder.inspector.range', { min: `${o.min} ${o.unit}`, max: `${o.max} ${o.unit}` }));
    const refused = o.validate?.(v);
    if (refused) return fail(refused);
    if (v !== o.value) { o.value = v; o.onCommit(v); } else revert();
  };
  input.addEventListener('change', commit);
  input.addEventListener('blur', () => { if (input.getAttribute('aria-invalid')) revert(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); else if (e.key === 'Escape') { revert(); input.blur(); } });
  return h('label', { class: 'field' }, h('span', { class: 'field__label' }, o.label), h('span', { class: 'field__box' }, input, h('span', { class: 'field__unit' }, o.unit)), msg);
}
