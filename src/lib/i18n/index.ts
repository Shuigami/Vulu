// Interface languages. Pure module: the app, the worker and the components all read it.
import en from './en';
import fr from './fr';

export const LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'locale';

export const isLocale = (v: unknown): v is Locale => LOCALES.includes(v as Locale);

/** `en.ts` is the reference: every other language must match its shape. */
export type Messages = typeof en;

const dictionaries: Record<Locale, Messages> = { en, fr };

export const messages = (locale: Locale): Messages => dictionaries[locale];

/** BCP 47 tag for Intl formatters. */
export const intlLocale: Record<Locale, string> = { en: 'en-GB', fr: 'fr-FR' };

/** Native name of each language, for the picker. */
export const localeName: Record<Locale, string> = { en: 'English', fr: 'Français' };
