// Interface languages. Pure module: the app, the worker and the components all read it.
import en from './en';
import fr from './fr';

export const LOCALES = ['en', 'fr'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'locale';

export const isLocale = (v: unknown): v is Locale => LOCALES.includes(v as Locale);

/**
 * The language of a first visit, from the browser's Accept-Language: the interface language it
 * prefers ("fr-CA" is French), else English.
 */
export function acceptedLocale(header: string | null | undefined): Locale {
	let best = { locale: DEFAULT_LOCALE, weight: 0 };
	for (const part of (header ?? '').split(',')) {
		const [tag, ...params] = part.split(';').map((s) => s.trim().toLowerCase());
		const locale = tag.split('-')[0];
		const q = params.find((p) => p.startsWith('q='));
		const weight = q ? Number(q.slice(2)) : 1;
		if (isLocale(locale) && weight > best.weight) best = { locale, weight };
	}
	return best.locale;
}

/** `en.ts` is the reference: every other language must match its shape. */
export type Messages = typeof en;

const dictionaries: Record<Locale, Messages> = { en, fr };

export const messages = (locale: Locale): Messages => dictionaries[locale];

/** BCP 47 tag for Intl formatters. */
export const intlLocale: Record<Locale, string> = { en: 'en-GB', fr: 'fr-FR' };

/** Native name of each language, for the picker. */
export const localeName: Record<Locale, string> = { en: 'English', fr: 'Français' };

/**
 * A status's name, the only one shown for it: "To read" and "Read" for manga and books. Without
 * a type (lists mixing every type) the names of what is watched.
 */
export const statusName = (m: Messages, status: string, type?: string | null): string =>
	((type === 'manga' || type === 'book') && m.statusRead[status]) ||
	m.status[status as keyof Messages['status']];
