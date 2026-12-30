// Works in the reader's language (#180). TMDB is queried in French, so `media.title` and
// `media.overview` are French; its English title and synopsis are kept in `media.extra.i18n.en`
// at import. AniList titles are the same in both languages; its synopses are English, and the
// French one of an anime matched on TMDB is kept in `extra.i18n.fr`. Books keep both (books.ts), their
// stored title being the original's ("Miecz przeznaczenia").
import { withoutMarkdown } from '../markdown';
import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { media } from './db/schema';
import type { Locale } from '../i18n';

/** Translations stored at import, by language: English for TMDB's works, both for books. */
export type WorkI18n = Partial<Record<Locale, { title?: string; overview?: string }>>;

/**
 * The language of the request being served (set by the app's server hook). The worker has
 * none: it reads stored titles, or picks per recipient with `localTitle`.
 */
export const requestLocale = new AsyncLocalStorage<Locale>();

/** SQL for a work's title in `locale` (the request's by default), else its stored title. */
export function titleSql(locale = requestLocale.getStore()) {
	return locale
		? sql<string>`coalesce(${media.extra} #>> ${`{i18n,${locale},title}`}, ${media.title})`
		: sql<string>`${media.title}`;
}

/** A work's title and synopsis in `locale`, from a row read whole. */
export function localWork(
	w: { title: string; overview?: string | null; extra?: unknown },
	locale: Locale
) {
	const t = (w.extra as { i18n?: WorkI18n } | null | undefined)?.i18n?.[locale];
	const overview = t?.overview || w.overview;
	// Open Library's descriptions are Markdown, those stored before it was removed at import too
	return {
		title: t?.title || w.title,
		overview: (overview && withoutMarkdown(overview)) || null
	};
}

/**
 * What to say of an anime's or a manga's synopsis on a French page, AniList having only English
 * ones: TMDB's translation (matched anime, `syncEpisodes`), or that it is in English.
 */
export function synopsisNote(
	w: { type: string; extra?: unknown },
	locale: Locale
): 'tmdb' | 'english' | null {
	if (locale !== 'fr' || (w.type !== 'anime' && w.type !== 'manga')) return null;
	const { i18n } = (w.extra ?? {}) as { i18n?: WorkI18n };
	return i18n?.fr?.overview ? 'tmdb' : 'english';
}
