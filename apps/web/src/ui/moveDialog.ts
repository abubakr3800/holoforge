/** Asks how far to move the selected rooms (metres), or to put them centred on the origin. */
import { openDialog } from './modal';
import { h } from './dom';

export type MoveChoice = { dx: number; dz: number } | null;

/** `centre` is the middle of the selection's bounding box now, so "centre at origin" is a plain offset. */
export function moveDialog(count: number, centre: [number, number]): Promise<MoveChoice> {
  const ar = document.documentElement.lang === 'ar';
  return openDialog<MoveChoice>((close) => {
    const num = (label: string) => {
      const input = h('input', { type: 'text', inputmode: 'decimal', value: '0', dir: 'ltr', 'aria-label': label }) as HTMLInputElement;
      return { input, el: h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), h('span', { class: 'field__box' }, input, h('span', { class: 'field__unit' }, 'm'))) };
    };
    const x = num(ar ? 'تحريك على X' : 'Move along X'), z = num(ar ? 'تحريك على Z' : 'Move along Z');
    const read = (i: HTMLInputElement) => Number(i.value.trim().replace(',', '.'));
    const apply = () => {
      const dx = read(x.input), dz = read(z.input);
      if (!Number.isFinite(dx) || !Number.isFinite(dz) || Math.abs(dx) > 1e5 || Math.abs(dz) > 1e5) { (Number.isFinite(dx) ? z : x).input.setAttribute('aria-invalid', 'true'); return; }
      close({ dx, dz });
    };
    for (const i of [x.input, z.input]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    queueMicrotask(() => { x.input.focus(); x.input.select(); });
    return [
      h('h2', { class: 'subhead' }, ar ? `تحريك ${count} غرفة` : `Move ${count} room${count === 1 ? '' : 's'}`),
      h('p', { style: 'margin: 0 0 12px; color: var(--dim)' }, ar ? `مركز المجموعة حاليًا: X ${centre[0].toFixed(1)} م ، Z ${centre[1].toFixed(1)} م` : `Group centre now: X ${centre[0].toFixed(1)} m, Z ${centre[1].toFixed(1)} m`),
      x.el, z.el,
      h('button', { class: 'btn', style: 'margin-top: 12px', onclick: () => close({ dx: -centre[0], dz: -centre[1] }) }, ar ? 'حطهم في سنتر الرسم (0 , 0)' : 'Centre on the origin (0, 0)'),
      h('div', { class: 'btn-row modal__actions' },
        h('button', { class: 'btn', onclick: () => close(null) }, ar ? 'إلغاء' : 'Cancel'),
        h('button', { class: 'btn btn--primary', onclick: apply }, ar ? 'تحريك' : 'Move')),
    ];
  }, null);
}
