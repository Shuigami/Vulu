import { titleSql } from './titles';
import type { PgBoss } from 'pg-boss';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { MEDIA_TYPES, type MediaType } from '../labels';
import type { Db } from './db';
import { media, mediaExternalIds, mediaTitles } from './db/schema';
import { QUEUES, requestJob, type SearchOutput } from './jobs';
import type { SearchResult } from './providers/types';

/** Below this many local results, providers are queried too (docs/v1-spec.md). */
export const LOCAL_ENOUGH = 5;

/**
 * Accent- and case-insensitive fuzzy search over all known titles of a media.
 * Uses word similarity (`<%`), so a query can match part of a longer title;
 * the expression matches media_titles_trgm_idx so the GIN index is used.
 * Adult media are excluded (V1 choice), and so is Japanese animation imported from TMDB before
 * anime went to AniList: the AniList entry is the one to show.
 */
export function searchMedia(
	db: Pick<Db, 'select'>,
	query: string,
	opts: { type?: MediaType; limit?: number } = {}
) {
	const q = sql`f_unaccent(lower(${query}))`;
	const title = sql`f_unaccent(lower(${mediaTitles.title}))`;
	const score = sql<number>`max(word_similarity(${q}, ${title}))`.mapWith(Number);
	return db
		.select({
			id: media.id,
			type: media.type,
			title: titleSql(),
			posterUrl: media.posterUrl,
			year: sql<number | null>`extract(year from ${media.startDate})::int`,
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
}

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
	signal?: AbortSignal
): Promise<{ type: MediaType; results: SearchResult[]; failed: boolean }> {
	let results: SearchResult[];
	try {
		({ results } = await requestJob<SearchOutput>(
			boss,
			QUEUES.search,
			{ type, query },
			undefined,
			signal
		));
	} catch (err) {
		if (!signal?.aborted) console.error('[search] provider search failed', err);
		return { type, results: [], failed: !signal?.aborted };
	}
	results = results.filter((r) => !r.isAdult);
	if (!results.length) return { type, results, failed: false };

	const known = await db
		.select({ provider: mediaExternalIds.provider, externalId: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.where(
			or(
				...results.map((r) =>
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
		results: results.filter((r) => !isKnown.has(`${r.provider}:${r.externalId}`)),
		failed: false
	};
}

/** All the types searched at once (quick add): waits for every provider. */
export async function searchProviders(
	db: Db,
	boss: PgBoss,
	query: string,
	type?: MediaType,
	signal?: AbortSignal
): Promise<{ results: SearchResult[]; failed: boolean }> {
	const parts = await Promise.all(
		(type ? [type] : MEDIA_TYPES).map((t) => searchProviderType(db, boss, query, t, signal))
	);
	return { results: parts.flatMap((p) => p.results), failed: parts.some((p) => p.failed) };
}
