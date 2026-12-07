/** Short messages at the bottom of the screen, and the translated text for a kernel issue. */
import type { Issue } from '@holoforge/plan-kernel';
import { t } from '../i18n';
import { h } from './dom';

export type Tone = 'info' | 'warn' | 'error';

export function toast(message: string, tone: Tone = 'info'): void {
  let stack = document.querySelector<HTMLElement>('.toasts');
  if (!stack) { stack = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(stack); }
  const el = h('div', { class: `toast toast--${tone}` }, message);
  stack.append(el);
  setTimeout(() => el.remove(), tone === 'info' ? 3500 : 6000);
}

/** The person-facing sentence for an issue code, in the current language. */
export const issueText = (issue: Issue): string => t(`builder.issues.${issue.code}`, (issue.params ?? {}) as Record<string, string | number>);

export const showIssues = (issues: readonly Issue[]): void => issues.forEach((i) => toast(issueText(i), i.severity === 'error' ? 'error' : 'warn'));
