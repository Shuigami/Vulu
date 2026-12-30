import { and, eq, gt, lt, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { providerCache } from '../db/schema';
import type { MediaType, PersonProvider } from './types';

export const DAY = 24 * 60 * 60;

/** The source of each media type, as named in cache keys. */
export const PROVIDER_OF: Record<MediaType, PersonProvider> = {
	movie: 'tmdb',
	tv: 'tmdb',
	anime: 'anilist',
	manga: 'anilist',
	book: 'openlibrary'
};

/** TMDB's language for a page's locale (#180), French (undefined) unless it is English. */
export const tmdbLanguage = (locale?: string) => (locale === 'en' ? 'en-US' : undefined);

/** A provider's name in cache keys: TMDB answers differ by language (#180). */
const listName = (provider: string, language?: string) =>
	provider === 'tmdb' && language ? `tmdb:${language}` : provider;

/** The same for searches and related works, where the books' titles and covers do too. */
export const cacheName = (provider: string, language?: string) =>
	language && (provider === 'tmdb' || provider === 'openlibrary')
		? `${provider}:${language}`
		: provider;

/** Keys of the lists the worker stores and the app reads itself (`requestCached`). */
export const listKeys = {
	discover: (
		{ type, externalId, kind }: { type: MediaType; externalId?: string; kind?: string },
		language?: string
	) => {
		const name = listName(PROVIDER_OF[type], language);
		// Books are named in the page's language there
		if (kind === 'classics') return `${cacheName(PROVIDER_OF[type], language)}:classics:${type}`;
		if (kind === 'upcoming') return `${name}:upcoming:${type}`;
		if (kind === 'sequels') return `${name}:sequels:${type}:${externalId ?? ''}`;
		return externalId ? `${name}:recs:${type}:${externalId}` : `${name}:trending:${type}`;
	},
	/** `series`: a book whose series is known, hence its other volumes (another list than before). */
	related: (type: MediaType, externalId: string, language?: string, series = false) =>
		`${cacheName(PROVIDER_OF[type], language)}:related:${type}${series ? '-series' : ''}:${externalId}`,
	person: (provider: PersonProvider, id: string, language?: string) =>
		`${listName(provider, language)}:person:${id}`
};

/** How long those lists stay readable once expired, while a refresh is on its way. */
const STALE_DAYS = 6;

/**
 * Returns the cached value for `key`, or computes, stores and returns it. Null results are not cached.
 * Values go through JSON: Dates come back as strings. `refresh` skips the read (scheduled refreshes);
 * `keep` says whether an answer is worth storing (not when a source failed).
 */
export async function cached<T>(
	db: Db,
	key: string,
	ttlSeconds: number,
	compute: () => Promise<T | null>,
	opts: { refresh?: boolean; keep?: (value: T) => boolean } = {}
): Promise<T | null> {
	if (!opts.refresh) {
		const [hit] = await db
			.select({ value: providerCache.value })
			.from(providerCache)
			.where(and(eq(providerCache.key, key), gt(providerCache.expiresAt, new Date())));
		if (hit) return hit.value as T;
	}

	const value = await compute();
	if (value === null) return null;
	if (opts.keep && !opts.keep(value)) return value;
	const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
	await db
		.insert(providerCache)
		.values({ key, value, expiresAt })
		.onConflictDoUpdate({ target: providerCache.key, set: { value, expiresAt } });
	return value;
}

/** The stored value for `key`, expired or not (`stale`); null when there is none. */
export async function readCached<T>(db: Db, key: string) {
	const [hit] = await db
		.select({ value: providerCache.value, expiresAt: providerCache.expiresAt })
		.from(providerCache)
		.where(eq(providerCache.key, key));
	return hit ? { value: hit.value as T, stale: hit.expiresAt <= new Date() } : null;
}

/** Deletes expired entries, the lists of `listKeys` a few days later; returns how many. */
export async function purgeExpired(db: Db): Promise<number> {
	const rows = await db
		.delete(providerCache)
		.where(
			and(
				lt(providerCache.expiresAt, new Date()),
				or(
					sql`${providerCache.key} !~ ':(trending|classics|recs|upcoming|sequels|related|person):'`,
					lt(providerCache.expiresAt, new Date(Date.now() - STALE_DAYS * DAY * 1000))
				)
			)
		)
		.returning({ key: providerCache.key });
	return rows.length;
}
