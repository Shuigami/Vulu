// Related and similar works on the media page (#173). Providers are reached through the worker.
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Db } from './db';
import { libraryEntries, media, mediaExternalIds } from './db/schema';
import { discover, keyOf, knownIds, oncePerWork, type DiscoverItem } from './discover';
import { QUEUES, requestCached, requestJob, type RelatedOutput } from './jobs';
import { listKeys, PROVIDER_OF, tmdbLanguage } from './providers/cache';
import { RELATION_KINDS, type RelatedResult } from './providers/types';
import { requestLocale } from './titles';

export type RelatedWork = DiscoverItem &
	Pick<RelatedResult, 'relation' | 'position'> & {
		/** The viewer's entry, when the work is in their library. */
		status: string | null;
		score: number | null;
	};

/**
 * Orders related works by kind (source first, then adaptations, the saga...), the saga by its
 * numbers, each work once; the work itself (a saga's part, a franchise season) is left out.
 * Pure, so it is easy to test.
 */
export function arrangeRelated(
	results: RelatedResult[],
	mediaId: number,
	known: Map<string, number>,
	entries: Map<number, { status: string; score: number | null }>
): RelatedWork[] {
	const seen = new Set<string>();
	const rank = (r: RelatedResult) => RELATION_KINDS.indexOf(r.relation);
	const items = results
		.filter((r) => !r.isAdult)
		.map((r, i) => ({ r, i }))
		.sort((a, b) => rank(a.r) - rank(b.r) || (a.r.position ?? 0) - (b.r.position ?? 0) || a.i - b.i)
		.flatMap(({ r }) => {
			const key = keyOf(r);
			const id = known.get(key) ?? null;
			if (seen.has(key) || id === mediaId) return [];
			seen.add(key);
			const entry = id === null ? undefined : entries.get(id);
			return [{ ...r, mediaId: id, status: entry?.status ?? null, score: entry?.score ?? null }];
		});
	return oncePerWork(items);
}

/** The viewer's status and score of catalogue works. */
async function entriesOf(db: Db, viewerId: string, ids: number[]) {
	const rows = ids.length
		? await db
				.select({
					mediaId: libraryEntries.mediaId,
					status: libraryEntries.status,
					score: libraryEntries.score
				})
				.from(libraryEntries)
				.where(and(eq(libraryEntries.userId, viewerId), inArray(libraryEntries.mediaId, ids)))
		: [];
	return new Map(rows.map((r) => [r.mediaId, r]));
}

/** Works related to a catalogue work: its source, adaptations, saga, sequels and spin-offs. */
export async function relatedWorks(
	db: Db,
	boss: PgBoss,
	mediaId: number,
	viewerId: string,
	timeout = 20000
) {
	const [primary] = await db
		.select({
			type: media.type,
			provider: mediaExternalIds.provider,
			externalId: mediaExternalIds.externalId,
			series: sql<boolean>`${media.type} = 'book' and jsonb_typeof(${media.extra} -> 'series') = 'object'`
		})
		.from(mediaExternalIds)
		.innerJoin(media, eq(media.id, mediaExternalIds.mediaId))
		.where(and(eq(mediaExternalIds.mediaId, mediaId), eq(mediaExternalIds.isPrimary, true)));
	// Another provider's id would name another work in the cache; a book only the BnF has goes by
	// its ISBN, its volumes by its series' name
	if (!primary || (primary.provider !== PROVIDER_OF[primary.type] && !primary.series)) return [];
	const results = await requestCached<RelatedResult[]>(
		db,
		boss,
		{ queue: QUEUES.related, data: { mediaId } },
		listKeys.related(
			primary.type,
			primary.externalId,
			tmdbLanguage(requestLocale.getStore()),
			primary.series
		),
		() =>
			requestJob<RelatedOutput>(boss, QUEUES.related, { mediaId }, timeout).then((o) => o.results)
	);
	const known = await knownIds(db, results);
	const entries = await entriesOf(db, viewerId, [...new Set(known.values())]);
	return arrangeRelated(results, mediaId, known, entries);
}

/**
 * "Similar": the provider's recommendations for this work (cached a day), without the works
 * the viewer already has (nor the work itself), each franchise once.
 */
export async function similarWorks(db: Db, boss: PgBoss, mediaId: number, viewerId: string) {
	const [primary] = await db
		.select({ type: media.type, externalId: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.innerJoin(media, eq(media.id, mediaExternalIds.mediaId))
		.where(and(eq(mediaExternalIds.mediaId, mediaId), eq(mediaExternalIds.isPrimary, true)));
	if (!primary) return [];
	const { type } = primary;
	const results = await discover(db, boss, {
		type,
		externalId: primary.externalId
	});
	const list = results.filter((r) => !r.isAdult);
	const known = await knownIds(db, list);
	const owned = await entriesOf(db, viewerId, [...new Set(known.values())]);
	return oncePerWork(
		list
			.map((r): DiscoverItem => ({ ...r, mediaId: known.get(keyOf(r)) ?? null }))
			.filter((r) => r.mediaId !== mediaId && (r.mediaId === null || !owned.has(r.mediaId)))
	).slice(0, 18);
}
