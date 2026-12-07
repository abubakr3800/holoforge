/** Small dialogs built on the browser's <dialog> element (focus trap, Esc to close and backdrop come for free). */
import { t } from '../i18n';
import { h } from './dom';

export function openDialog<T>(build: (close: (v: T) => void, dialog: HTMLDialogElement) => Node[], onCancel: T): Promise<T> {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'modal' });
    const close = (v: T) => { dialog.close(); dialog.remove(); resolve(v); };
    dialog.append(...build(close, dialog));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(onCancel); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Asks for a name. Resolves with the trimmed text, or null if cancelled. */
export function promptName(title: string, initial: string, confirmLabel: string): Promise<string | null> {
  return openDialog<string | null>((close) => {
    const input = h('input', { type: 'text', value: initial, 'aria-label': t('builder.landing.nameLabel'), maxlength: '120' });
    const ok = () => { const v = input.value.trim(); if (v) close(v); else input.focus(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    queueMicrotask(() => { input.focus(); input.select(); });
    return [h('h2', { class: 'subhead' }, title), h('label', { class: 'field' }, h('span', { class: 'field__label' }, t('builder.landing.nameLabel')), h('span', { class: 'field__box' }, input)),
      h('div', { class: 'btn-row modal__actions' }, h('button', { class: 'btn', onclick: () => close(null) }, t('builder.landing.cancel')), h('button', { class: 'btn btn--primary', onclick: ok }, confirmLabel))];
  }, null);
}

/** Asks a yes/no question. `danger` makes the confirm button red. */
export function confirmDialog(title: string, message: string, confirmLabel: string, danger = false): Promise<boolean> {
  return openDialog<boolean>((close) => [h('h2', { class: 'subhead' }, title), h('p', {}, message),
    h('div', { class: 'btn-row modal__actions' }, h('button', { class: 'btn', onclick: () => close(false) }, t('builder.landing.cancel')), h('button', { class: danger ? 'btn btn--danger' : 'btn btn--primary', onclick: () => close(true) }, confirmLabel))], false);
}

/** Asks to pick one of several actions. Resolves with the index of the chosen one, or null if closed. The first option is the primary button. */
export function choiceDialog(title: string, message: string, options: readonly string[]): Promise<number | null> {
  return openDialog<number | null>((close) => [h('h2', { class: 'subhead' }, title), h('p', {}, message),
    h('div', { class: 'modal__stack' }, ...options.map((label, i) => h('button', { class: i === 0 ? 'btn btn--primary' : 'btn', onclick: () => close(i) }, label)))], null);
}
