/**
 * Tiny translator for the shared AR/EN catalogs in packages/i18n (the same files the CI parity check reads).
 * t('builder.tools.room') returns the string for the current language; {name} placeholders and
 * ICU plurals like {count, plural, =0 {..} one {# room} other {# rooms}} are supported.
 */
import en from '../../../packages/i18n/locales/en.json';
import ar from '../../../packages/i18n/locales/ar.json';

export type Lang = 'en' | 'ar';
const catalogs: Record<Lang, unknown> = { en, ar };
let current: Lang = 'en';

export const setLang = (lang: Lang): void => { current = lang; };
export const getLang = (): Lang => current;

function lookup(tree: unknown, key: string): string | undefined {
  let node: unknown = tree;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

const PLURAL = /\{(\w+),\s*plural,\s*((?:[^{}]|\{[^{}]*\})*)\}/g;
const BRANCH = /(=\d+|\w+)\s*\{([^{}]*)\}/g;

/** Resolves one plural block: exact "=n" first, then the language's plural category, then "other". */
function plural(lang: Lang, n: number, branches: string): string {
  const table = new Map<string, string>();
  for (const m of branches.matchAll(BRANCH)) table.set(m[1], m[2]);
  const pick = table.get(`=${n}`) ?? table.get(new Intl.PluralRules(lang).select(n)) ?? table.get('other') ?? '';
  return pick.replace(/#/g, String(n));
}

export function t(key: string, params: Record<string, string | number> = {}): string {
  const raw = lookup(catalogs[current], key) ?? lookup(catalogs.en, key) ?? key;
  return raw
    .replace(PLURAL, (_m, name: string, branches: string) => plural(current, Number(params[name] ?? 0), branches))
    .replace(/\{(\w+)\}/g, (_m, name: string) => String(params[name] ?? `{${name}}`));
}

/** Name in the current language, falling back to the other one, then to a default. */
export function pickName(name: { ar?: string; en?: string }, fallback = ''): string {
  return (current === 'ar' ? name.ar || name.en : name.en || name.ar) || fallback;
}
