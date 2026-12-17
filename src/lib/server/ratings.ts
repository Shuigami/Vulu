// Ratings from sources that own no type (#172): IMDb (its daily dataset), Trakt, MyAnimeList and
// Google Books, found from the ids the work already has. Worker only. Kept apart from the type's
// provider's ratings, in `media.extra.moreRatings` (one key per source, null once asked and
// nothing found), so re-imports (which rewrite `extra.ratings`) leave them alone.
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import type { MediaType } from '../labels';
import type { Db } from './db';
import { media, mediaExternalIds } from './db/schema';
import { createRateLimiter, fetchJson, USER_AGENT, type Fetch } from './providers/http';
import { providerRating, type ProviderRating, type RatingSource } from './providers/types';

export type MoreRatings = Partial<Record<RatingSource, ProviderRating | null>>;

/** The work's ids and what the lookups need to know of it. */
type Work = {
	type: MediaType;
	title: string;
	authors: string[];
	ids: Partial<Record<string, string>>;
};

/** One source: null when it cannot rate this work (no id, wrong type). */
type Source = (w: Work) => Promise<ProviderRating[]> | null;

const IMDB_DATASET = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const imdbUrl = (id: string) => `https://www.imdb.com/title/${id}/`;

/** The sources a worker can reach: each one without its key is left out. */
export function createRatingSources(
	env: Record<string, string | undefined>,
	fetch: Fetch = globalThis.fetch
): Partial<Record<Exclude<RatingSource, 'imdb'>, Source>> {
	const traktId = env.TRAKT_CLIENT_ID;
	const malId = env.MAL_CLIENT_ID;
	const trakt = createRateLimiter(120);
	const mal = createRateLimiter(60);
	const books = createRateLimiter(60);
	return {
		// Trakt knows works by their IMDb id; anime have none (AniList works)
		...(traktId && {
			trakt: (w) => {
				const imdb = w.ids.imdb;
				if (!imdb || (w.type !== 'movie' && w.type !== 'tv')) return null;
				const kind = w.type === 'movie' ? 'movies' : 'shows';
				return fetchJson<{ rating: number; votes: number }>(
					'trakt',
					`https://api.trakt.tv/${kind}/${imdb}/ratings`,
					{
						fetch,
						limiter: trakt,
						headers: { 'trakt-api-version': '2', 'trakt-api-key': traktId }
					}
				).then((r) =>
					providerRating('trakt', r?.rating, 10, r?.votes, `https://trakt.tv/search/imdb/${imdb}`)
				);
			}
		}),
		...(malId && {
			mal: (w) => {
				const id = w.ids.mal;
				if (!id || (w.type !== 'anime' && w.type !== 'manga')) return null;
				return fetchJson<{ mean?: number; num_scoring_users?: number }>(
					'mal',
					`https://api.myanimelist.net/v2/${w.type}/${id}?fields=mean,num_scoring_users`,
					{ fetch, limiter: mal, headers: { 'X-MAL-CLIENT-ID': malId } }
				).then((r) =>
					providerRating(
						'mal',
						r?.mean,
						10,
						r?.num_scoring_users,
						`https://myanimelist.net/${w.type}/${id}`
					)
				);
			}
		}),
		// No ISBN on works (Open Library editions vary): the volume of that exact title and author
		google_books: (w) => {
			if (w.type !== 'book' || !w.authors.length) return null;
			const q = `intitle:"${w.title}" inauthor:"${w.authors[0]}"`;
			const key = env.GOOGLE_BOOKS_API_KEY ? `&key=${env.GOOGLE_BOOKS_API_KEY}` : '';
			type Volume = {
				volumeInfo: {
					title?: string;
					averageRating?: number;
					ratingsCount?: number;
					infoLink?: string;
				};
			};
			return fetchJson<{ items?: Volume[] }>(
				'google_books',
				`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5${key}`,
				{ fetch, limiter: books }
			).then((r) => {
				const same = (t?: string) => !!t && t.toLowerCase() === w.title.toLowerCase();
				// The best rated edition of it: Google spreads ratings over editions
				const v = (r?.items ?? [])
					.map((i) => i.volumeInfo)
					.filter((v) => same(v.title) && v.averageRating)
					.sort((a, b) => (b.ratingsCount ?? 0) - (a.ratingsCount ?? 0))[0];
				return v
					? providerRating('google_books', v.averageRating, 5, v.ratingsCount, v.infoLink ?? '')
					: [];
			});
		}
	};
}

/**
 * Stores the ratings found, one key per source (the others stay as they were). `asked`: the
 * per-work sources were asked (`extra.moreRatingsAt`), so the backfill leaves the work.
 */
async function saveRatings(db: Db, mediaId: number, found: MoreRatings, asked = false) {
	const merged = sql`jsonb_set(${media.extra}, '{moreRatings}',
		coalesce(${media.extra} -> 'moreRatings', '{}'::jsonb) || ${JSON.stringify(found)}::jsonb)`;
	await db
		.update(media)
		.set({
			extra: asked ? sql`${merged} || jsonb_build_object('moreRatingsAt', now()::date)` : merged
		})
		.where(eq(media.id, mediaId));
}

/**
 * Asks every source that can rate the work (#172). A source that fails keeps its last rating, and
 * never fails the job: they only enrich the page. Returns the sources answered.
 */
export async function updateRatings(
	db: Db,
	sources: ReturnType<typeof createRatingSources>,
	mediaId: number
) {
	const rows = await db
		.select({
			type: media.type,
			title: media.title,
			authors: sql<string[] | null>`${media.extra} -> 'authors'`,
			provider: mediaExternalIds.provider,
			externalId: mediaExternalIds.externalId
		})
		.from(media)
		.leftJoin(mediaExternalIds, eq(mediaExternalIds.mediaId, media.id))
		.where(eq(media.id, mediaId))
		// An anime franchise has one MAL id per season: the oldest (lowest) speaks for it
		.orderBy(
			desc(mediaExternalIds.isPrimary),
			sql`length(${mediaExternalIds.externalId})`,
			asc(mediaExternalIds.externalId)
		);
	if (!rows.length) return [];
	const ids: Work['ids'] = {};
	for (const r of rows) if (r.provider) ids[r.provider] ??= r.externalId!;
	const work: Work = {
		type: rows[0].type,
		title: rows[0].title,
		authors: Array.isArray(rows[0].authors) ? rows[0].authors : [],
		ids
	};

	const asked = Object.entries(sources).flatMap(([name, source]) => {
		const p = source(work);
		return p ? [[name as RatingSource, p] as const] : [];
	});
	const settled = await Promise.allSettled(asked.map(([, p]) => p));
	const found: MoreRatings = {};
	settled.forEach((r, i) => {
		if (r.status === 'fulfilled') found[asked[i][0]] = r.value[0] ?? null;
		else console.warn(`[ratings] ${asked[i][0]} of media ${mediaId} failed`, r.reason);
	});
	await saveRatings(db, mediaId, found, true);
	return Object.keys(found);
}

/** Works whose per-work sources were never asked (#172 backfill), by id after `after`. */
export async function mediaWithoutMoreRatings(db: Db, after: number, limit: number) {
	const rows = await db
		.select({ id: media.id })
		.from(media)
		.where(and(isNull(sql`${media.extra} -> 'moreRatingsAt'`), sql`${media.id} > ${after}`))
		.orderBy(asc(media.id))
		.limit(limit);
	return rows.map((r) => r.id);
}

/**
 * IMDb ratings of the catalogue's works, from IMDb's daily dataset (no API: ~8 MB gzipped, every
 * title rated). Streamed line by line, keeping only the ids the catalogue has, so memory holds
 * those alone. Returns how many works got a rating.
 */
export async function importImdbRatings(db: Db, fetch: Fetch = globalThis.fetch) {
	const known = await db
		.select({ mediaId: mediaExternalIds.mediaId, imdb: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.where(eq(mediaExternalIds.provider, 'imdb'));
	const byId = new Map<string, number[]>();
	for (const k of known) byId.set(k.imdb, [...(byId.get(k.imdb) ?? []), k.mediaId]);
	if (!byId.size) return 0;

	const res = await fetch(IMDB_DATASET, { headers: { 'User-Agent': USER_AGENT } });
	if (!res.ok || !res.body) throw new Error(`IMDb dataset: HTTP ${res.status}`);
	const found = new Map<number, ProviderRating | null>();
	const lines = createInterface({
		input: Readable.fromWeb(res.body as import('node:stream/web').ReadableStream).pipe(
			createGunzip()
		),
		crlfDelay: Infinity
	});
	for await (const line of lines) {
		const [id, average, votes] = line.split('\t'); // tconst, averageRating, numVotes
		const ids = byId.get(id);
		if (!ids) continue;
		const rating = providerRating('imdb', Number(average), 10, Number(votes), imdbUrl(id))[0];
		for (const mediaId of ids) found.set(mediaId, rating ?? null);
	}
	for (const [mediaId, rating] of found) await saveRatings(db, mediaId, { imdb: rating });
	return [...found.values()].filter(Boolean).length;
}

/** Which ratings a work's page shows first, by type (at most `RATINGS_SHOWN`). */
const PREFERRED: Record<MediaType, ProviderRating['source'][]> = {
	movie: ['imdb', 'tmdb', 'trakt'],
	tv: ['imdb', 'tmdb', 'trakt'],
	anime: ['mal', 'anilist'],
	manga: ['mal', 'anilist'],
	book: ['openlibrary', 'google_books']
};
export const RATINGS_SHOWN = 3;

/** The provider's ratings and the other sources', most familiar first for the type. */
export function shownRatings(type: MediaType, extra: Record<string, unknown>) {
	const own = Array.isArray(extra.ratings) ? (extra.ratings as ProviderRating[]) : [];
	const more = Object.values((extra.moreRatings ?? {}) as MoreRatings).filter(
		(r): r is ProviderRating => !!r
	);
	const rank = (r: ProviderRating) => {
		const i = PREFERRED[type].indexOf(r.source);
		return i < 0 ? PREFERRED[type].length : i;
	};
	return [...own, ...more].sort((a, b) => rank(a) - rank(b)).slice(0, RATINGS_SHOWN);
}
