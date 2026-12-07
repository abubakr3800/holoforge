/** Two-language text for the lab controls: the English and Arabic wording sit next to each other where they are used. */
import { getLang } from '../i18n';

export const tx = (en: string, ar: string): string => (getLang() === 'ar' ? ar : en);
export const nameOf = (o: { en: string; ar: string }): string => tx(o.en, o.ar);
