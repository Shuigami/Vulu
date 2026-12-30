import { LOCAL_ENOUGH } from '../search-waves';
import { titleSql } from './titles';
import type { PgBoss } from 'pg-boss';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { MEDIA_TYPES, type MediaType } from '../labels';
import type { BookSeries } from '../book-titles';
import type { Db } from './db';
import { media, mediaExternalIds, mediaTitles } from './db/schema';
import { QUEUES, requestJob, type SearchOutput } from './jobs';
import type { Provider, SearchResult } from './providers/types';

/** Has Latin letters: a query in Latin script ranks titles in other scripts last (#179). */
const LATIN = /\p{Script=Latin}/u;

/** Below this many local results, providers are queried too (docs/v1-spec.md). */
export { LOCAL_ENOUGH };

/**
 * The types to ask providers for: all of them when the catalogue has little, and books whatever
 * it has, since a few volumes of a series would hide the one missing.
 */
export const remoteTypes = (local: number, type?: MediaType): MediaType[] =>
	local < LOCAL_ENOUGH
		? type
			? [type]
			: [...MEDIA_TYPES]
		: !type || type === 'book'
			? ['book']
			: [];

/**
 * Accent- and case-insensitive fuzzy search over all known titles of a media.
 * Uses word similarity (`<%`), so a query can match part of a longer title;
 * the expression matches media_titles_trgm_idx so the GIN index is used.
 * Adult media are excluded (V1 choice), and so is Japanese animation imported from TMDB before
 * anime went to AniList: the AniList entry is the one to show. Titles in another script than
 * the query's come after the rest (#179).
 */
export async function searchMedia(
	db: Pick<Db, 'select'>,
	query: string,
	opts: { type?: MediaType; limit?: number } = {}
) {
	const q = sql`f_unaccent(lower(${query}))`;
	const title = sql`f_unaccent(lower(${mediaTitles.title}))`;
	const score = sql<number>`max(word_similarity(${q}, ${title}))`.mapWith(Number);
	const rows = await db
		.select({
			id: media.id,
			type: media.type,
			title: titleSql(),
			posterUrl: media.posterUrl,
			year: sql<number | null>`extract(year from ${media.startDate})::int`,
			// Books: "Andrzej Sapkowski", volume 2 of "Sorceleur"
			authors: sql<
				string[] | null
			>`case when ${media.type} = 'book' then ${media.extra} -> 'authors' end`,
			series: sql<BookSeries | null>`${media.extra} -> 'series'`,
			score
		})
		.from(mediaTitles)
		.innerJoin(media, eq(media.id, mediaTitles.mediaId))
		.where(
			and(
				sql`${q} <% ${title}`,
				eq(media.isAdult, false),
				sql`not (${media.type} in ('movie', 'tv') and ${media.extra}->>'originalLanguage' = 'ja'
					and ${media.extra}->'genres' @> '["Animation"]')`,
				opts.type ? eq(media.type, opts.type) : undefined
			)
		)
		.groupBy(media.id)
		.orderBy(desc(score))
		.limit(opts.limit ?? 20);
	if (!LATIN.test(query)) return rows;
	return [...rows.filter((r) => LATIN.test(r.title)), ...rows.filter((r) => !LATIN.test(r.title))];
}

/** `openlibrary:OL1W` as an external id. */
const aliasId = (alias: string) => {
	const [provider, externalId] = alias.split(':');
	return { provider: provider as Provider, externalId };
};

export type LocalResult = Awaited<ReturnType<typeof searchMedia>>[number];

/**
 * Provider results for one type, through the worker. Results already in the catalogue are
 * dropped (the local search shows them). `failed` is true when the provider could not answer,
 * so the page can say results may be missing.
 */
export async function searchProviderType(
	db: Db,
	boss: PgBoss,
	query: string,
	type: MediaType,
	{ signal, quick = false }: { signal?: AbortSignal; quick?: boolean } = {}
): Promise<{ type: MediaType; results: SearchResult[]; failed: boolean }> {
	let results: SearchResult[];
	try {
		({ results } = await requestJob<SearchOutput>(
			boss,
			QUEUES.search,
			{ type, query, ...(quick && { quick }) },
			// Two catalogues for books, slower ones
			type === 'book' && !quick ? 16_000 : undefined,
			signal
		));
	} catch (err) {
		if (!signal?.aborted) console.error('[search] provider search failed', err);
		return { type, results: [], failed: !signal?.aborted };
	}
	results = results.filter((r) => !r.isAdult);
	if (!results.length) return { type, results, failed: false };

	// A later season's previous one may be known (a franchise), so its id is looked up too (#179)
	const ids = [
		...results.map((r) => ({ provider: r.provider, externalId: r.externalId })),
		...results.flatMap((r) =>
			r.seasonOf ? [{ provider: r.provider, externalId: r.seasonOf }] : []
		),
		// A book's other records: it may be in the catalogue under one of them
		...results.flatMap((r) => (r.aliases ?? []).map(aliasId))
	];
	const known = await db
		.select({ provider: mediaExternalIds.provider, externalId: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.where(
			or(
				...ids.map((r) =>
					and(
						eq(mediaExternalIds.provider, r.provider),
						eq(mediaExternalIds.externalId, r.externalId)
					)
				)
			)
		);
	const isKnown = new Set(known.map((k) => `${k.provider}:${k.externalId}`));
	return {
		type,
		results: arrangeResults(
			results.filter(
				(r) =>
					!isKnown.has(`${r.provider}:${r.externalId}`) && !r.aliases?.some((a) => isKnown.has(a))
			),
			query,
			isKnown
		),
		failed: false
	};
}

/**
 * Provider results as the page lists them (#179): a series' later seasons leave when their
 * franchise is in the list or the catalogue (`known`, as `provider:id`), the main works come
 * before specials and spin-offs, and titles in another script than the query's ("葬送のフリーレン"
 * for "frieren") after the rest. Otherwise the provider's order.
 */
export function arrangeResults(results: SearchResult[], query: string, known: Set<string>) {
	const shown = new Set(results.map((r) => `${r.provider}:${r.externalId}`));
	const latin = LATIN.test(query);
	const rank = (r: SearchResult) => (latin && !LATIN.test(r.title) ? 2 : 0) + (r.sideOf ? 1 : 0);
	return results
		.filter((r) => {
			const prev = r.seasonOf && `${r.provider}:${r.seasonOf}`;
			return !prev || (!shown.has(prev) && !known.has(prev));
		})
		.map((r, i) => ({ r, i }))
		.sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
		.map(({ r }) => r);
}

/** All the types searched at once (quick add): waits for every provider, `quick` not for the BnF. */
export async function searchProviders(
	db: Db,
	boss: PgBoss,
	query: string,
	type?: MediaType,
	opts: { signal?: AbortSignal; quick?: boolean } = {}
): Promise<{ results: SearchResult[]; failed: boolean }> {
	const parts = await Promise.all(
		(type ? [type] : MEDIA_TYPES).map((t) =>
			searchProviderType(db, boss, query, t, { ...opts, quick: opts.quick && t === 'book' })
		)
	);
	return { results: parts.flatMap((p) => p.results), failed: parts.some((p) => p.failed) };
}
