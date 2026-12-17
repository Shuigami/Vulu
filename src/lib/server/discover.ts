// Home page discovery: provider trending, recommendations from what the user liked,
// and what is popular among Vulu members. Providers are reached through the worker.
import { and, count, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { messages, type Locale } from '../i18n';
import type { MediaType } from '../labels';
import { dateFormat, dayKey, shortDate } from './calendar';
import type { Db } from './db';
import {
	activityEvents,
	libraryEntries,
	media,
	mediaExternalIds,
	seasons,
	users
} from './db/schema';
import { QUEUES, requestJob, type DiscoverJob, type PersonOutput, type SearchOutput } from './jobs';
import type { Credits, PersonProvider, SearchResult } from './providers/types';
import { visibleTo } from './social';

/** A provider result, linked to the catalogue when Vulu already has it. */
export type DiscoverItem = SearchResult & { mediaId: number | null; because?: string };

export const keyOf = (r: { provider: string; externalId: string }) =>
	`${r.provider}:${r.externalId}`;

/** Seasons of one anime franchise are one work here: keep the first of them. */
export const oncePerWork = <T extends DiscoverItem>(items: T[]) =>
	items.filter(
		(r, i) => r.mediaId === null || items.findIndex((o) => o.mediaId === r.mediaId) === i
	);

/** Catalogue ids of provider results already imported, by `provider:externalId`. */
export async function knownIds(db: Db, results: SearchResult[]) {
	if (!results.length) return new Map<string, number>();
	const rows = await db
		.select({
			provider: mediaExternalIds.provider,
			externalId: mediaExternalIds.externalId,
			mediaId: mediaExternalIds.mediaId
		})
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
	return new Map(rows.map((r) => [keyOf(r), r.mediaId]));
}

const discover = (boss: PgBoss, job: DiscoverJob) =>
	requestJob<SearchOutput>(boss, QUEUES.discover, job).then((o) => o.results);

/** Trending works of one type. */
export async function trending(db: Db, boss: PgBoss, type: MediaType) {
	const list = (await discover(boss, { type })).filter((r) => !r.isAdult).slice(0, 18);
	const known = await knownIds(db, list);
	return oncePerWork(
		list.map((r): DiscoverItem => ({ ...r, mediaId: known.get(keyOf(r)) ?? null }))
	);
}

/**
 * Merges the recommendations of several liked works: a work recommended from more of them
 * ranks higher, then by its best position. `exclude` holds `provider:externalId` keys.
 */
export function rankRecommendations(
	lists: { seed: string; results: SearchResult[] }[],
	exclude: Set<string>,
	limit = 18
) {
	const byKey = new Map<
		string,
		{ result: SearchResult; because: string; hits: number; best: number }
	>();
	for (const { seed, results } of lists) {
		results.forEach((result, position) => {
			const key = keyOf(result);
			if (result.isAdult || exclude.has(key)) return;
			const seen = byKey.get(key);
			if (seen) {
				seen.hits++;
				seen.best = Math.min(seen.best, position);
			} else byKey.set(key, { result, because: seed, hits: 1, best: position });
		});
	}
	return [...byKey.values()]
		.sort((a, b) => b.hits - a.hits || a.best - b.best)
		.slice(0, limit)
		.map((c) => ({ ...c.result, because: c.because }));
}

/** The catalogue ids of `results` that are in the user's library, as `provider:externalId` keys. */
async function ownedKeys(db: Db, userId: string, known: Map<string, number>) {
	if (!known.size) return new Set<string>();
	const owned = await db
		.select({ mediaId: libraryEntries.mediaId })
		.from(libraryEntries)
		.where(
			and(eq(libraryEntries.userId, userId), inArray(libraryEntries.mediaId, [...known.values()]))
		);
	const ids = new Set(owned.map((o) => o.mediaId));
	return new Set([...known].filter(([, id]) => ids.has(id)).map(([key]) => key));
}

/** Recommendations from the user's favourite and best-rated works (books have none). */
export async function recommendations(db: Db, boss: PgBoss, userId: string) {
	const seeds = await db
		.select({
			title: media.title,
			type: media.type,
			externalId: mediaExternalIds.externalId
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.innerJoin(
			mediaExternalIds,
			and(eq(mediaExternalIds.mediaId, media.id), eq(mediaExternalIds.isPrimary, true))
		)
		.where(
			and(
				eq(libraryEntries.userId, userId),
				ne(media.type, 'book'),
				or(eq(libraryEntries.isFavorite, true), gte(libraryEntries.score, 70))
			)
		)
		.orderBy(
			desc(libraryEntries.isFavorite),
			sql`${libraryEntries.score} desc nulls last`,
			desc(libraryEntries.updatedAt)
		)
		.limit(5);
	if (!seeds.length) return [];

	const settled = await Promise.allSettled(
		seeds.map((s) => discover(boss, { type: s.type, externalId: s.externalId }))
	);
	const lists = seeds.map((s, i) => {
		const r = settled[i];
		return { seed: s.title, results: r.status === 'fulfilled' ? r.value : [] };
	});

	// Leave out what the user already has
	const known = await knownIds(
		db,
		lists.flatMap((l) => l.results)
	);
	const exclude = await ownedKeys(db, userId, known);
	return oncePerWork(
		rankRecommendations(lists, exclude).map((r): DiscoverItem => ({
			...r,
			mediaId: known.get(keyOf(r)) ?? null
		}))
	);
}

/** Works with the most members active on them this week (imports left out). */
export function popularOnVulu(db: Db, viewerId: string, limit = 12) {
	const members = sql<number>`count(distinct ${activityEvents.userId})::int`;
	return db
		.select({
			mediaId: media.id,
			title: media.title,
			type: media.type,
			posterUrl: media.posterUrl,
			members
		})
		.from(activityEvents)
		.innerJoin(users, eq(users.id, activityEvents.userId))
		.innerJoin(
			libraryEntries,
			and(
				eq(libraryEntries.userId, activityEvents.userId),
				eq(libraryEntries.mediaId, activityEvents.mediaId)
			)
		)
		.innerJoin(media, eq(media.id, activityEvents.mediaId))
		.where(
			and(
				gte(activityEvents.occurredAt, sql`now() - interval '7 days'`),
				ne(activityEvents.source, 'import'),
				eq(media.isAdult, false),
				visibleTo(viewerId)
			)
		)
		.groupBy(media.id)
		.orderBy(desc(members), desc(sql`max(${activityEvents.occurredAt})`))
		.limit(limit);
}

/** Types with an upcoming list at their provider (Open Library has none). */
const UPCOMING_TYPES: MediaType[] = ['movie', 'tv', 'anime', 'manga'];
/** Crew roles that make someone's next work worth showing (#166). */
const MAKERS = ['director', 'creator', 'author', 'story'];
const PERSON_PROVIDER: Record<MediaType, PersonProvider> = {
	movie: 'tmdb',
	tv: 'tmdb',
	anime: 'anilist',
	manga: 'anilist',
	book: 'openlibrary'
};

/** Not out yet on `today` ("2026-12-17"); a work without any date only counts when `dateless`. */
export function notOutYet(
	r: Pick<SearchResult, 'releaseDate' | 'year'>,
	today: string,
	dateless: boolean
) {
	const date = r.releaseDate || (r.year ? String(r.year) : null);
	return date ? date >= today.slice(0, date.length) : dateless;
}

/** "Tomorrow", "In 12 days", "12 Mar 2027", "March 2027", "2027" or "Announced". */
export function releaseWhen(date: string | null | undefined, today: string, locale: Locale) {
	const m = messages(locale).home;
	if (!date) return m.announced;
	const [y, month, day] = date.split('-').map(Number);
	if (!month) return String(y);
	if (!day)
		return dateFormat(locale, { month: 'long', year: 'numeric' }).format(
			new Date(Date.UTC(y, month - 1, 15))
		);
	const days = Math.round((Date.UTC(y, month - 1, day) - Date.parse(today)) / 86_400_000);
	if (days <= 0) return m.today;
	if (days === 1) return m.tomorrow;
	if (days <= 30) return m.releaseIn(days);
	return shortDate(new Date(Date.UTC(y, month - 1, day, 12)), locale);
}

export type ComingSoonItem = DiscoverItem & {
	/** When it comes out, in the page's language. */
	release: string;
	/** The liked work it follows, or the liked person who made it. */
	sequelOf?: string;
	by?: string;
};
type Source = { results: SearchResult[]; dateless: boolean; sequelOf?: string; by?: string };

/** Merges the sources in order (best first), keeping works not out yet and not adult, each once. */
export function pickComingSoon(sources: Source[], today: string, limit = 60) {
	const seen = new Set<string>();
	const out: (SearchResult & Pick<ComingSoonItem, 'sequelOf' | 'by'>)[] = [];
	for (const { results, dateless, sequelOf, by } of sources)
		for (const r of results) {
			const key = keyOf(r);
			if (seen.has(key) || r.isAdult || !notOutYet(r, today, dateless)) continue;
			seen.add(key);
			out.push({ ...r, ...(sequelOf && { sequelOf }), ...(by && { by }) });
		}
	return out.slice(0, limit);
}

/** Lists of each type taken in turn: the first of each, then the second of each... */
const roundRobin = <T>(lists: T[][]) =>
	Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) =>
		lists.flatMap((l) => (i < l.length ? [l[i]] : []))
	).flat();

/**
 * "Coming soon" (#166): works not out yet, best first: what follows the member's liked works
 * (film sequels, AniList sequels and adaptations), new works of the people behind them, then
 * the providers' popular upcoming works, the member's most tracked types first. Signed out:
 * the popular ones only. Works in the library (muted ones too) are left out.
 */
export async function comingSoon(db: Db, boss: PgBoss, userId: string | null, locale: Locale) {
	const today = dayKey(new Date());
	const liked = userId
		? await db
				.select({
					title: media.title,
					type: media.type,
					credits: sql<Credits | null>`${media.extra}->'credits'`,
					// A franchise follows its latest AniList season
					externalId: sql<string>`coalesce((select ${seasons.anilistId} from ${seasons}
						where ${seasons.mediaId} = ${media.id} and ${seasons.anilistId} is not null
						order by ${seasons.number} desc limit 1), ${mediaExternalIds.externalId})`
				})
				.from(libraryEntries)
				.innerJoin(media, eq(media.id, libraryEntries.mediaId))
				.innerJoin(
					mediaExternalIds,
					and(eq(mediaExternalIds.mediaId, media.id), eq(mediaExternalIds.isPrimary, true))
				)
				.where(
					and(
						eq(libraryEntries.userId, userId),
						ne(libraryEntries.status, 'planned'),
						or(
							eq(libraryEntries.isFavorite, true),
							gte(libraryEntries.score, 70),
							isNull(libraryEntries.score)
						)
					)
				)
				.orderBy(
					desc(libraryEntries.isFavorite),
					sql`${libraryEntries.score} desc nulls last`,
					desc(libraryEntries.updatedAt)
				)
				.limit(20)
		: [];
	const types = userId
		? await db
				.select({ type: media.type })
				.from(libraryEntries)
				.innerJoin(media, eq(media.id, libraryEntries.mediaId))
				.where(eq(libraryEntries.userId, userId))
				.groupBy(media.type)
				.orderBy(desc(count()))
				.then((rows) => rows.map((r) => r.type))
		: [];

	// The people behind several liked works first
	const people = new Map<
		string,
		{ provider: PersonProvider; id: string; name: string; n: number }
	>();
	for (const w of liked)
		for (const p of w.credits?.crew ?? [])
			if (p.id && p.roles.some((r) => MAKERS.includes(r))) {
				const provider = PERSON_PROVIDER[w.type];
				const key = `${provider}:${p.id}`;
				const seen = people.get(key);
				if (seen) seen.n++;
				else people.set(key, { provider, id: p.id, name: p.name, n: 1 });
			}
	const makers = [...people.values()].sort((a, b) => b.n - a.n).slice(0, 5);
	const sequelSeeds = liked.filter((w) => w.type !== 'tv' && w.type !== 'book').slice(0, 8);
	const upcomingTypes = [...new Set([...types, ...UPCOMING_TYPES])].filter((t) =>
		UPCOMING_TYPES.includes(t)
	);

	const none = () => [] as SearchResult[];
	const [sequels, works, popular] = await Promise.all([
		Promise.all(
			sequelSeeds.map((w) =>
				discover(boss, { type: w.type, externalId: w.externalId, kind: 'sequels' }).catch(none)
			)
		),
		Promise.all(
			makers.map((p) =>
				requestJob<PersonOutput>(boss, QUEUES.person, { provider: p.provider, id: p.id }, 15000)
					.then((o) => o.person?.works ?? [])
					.catch(none)
			)
		),
		Promise.all(upcomingTypes.map((type) => discover(boss, { type, kind: 'upcoming' }).catch(none)))
	]);
	const sources: Source[] = [
		...sequels.map((results, i) => ({ results, dateless: true, sequelOf: sequelSeeds[i].title })),
		// Undated works on someone's page may be old ones the provider never dated
		...works.map((results, i) => ({ results, dateless: false, by: makers[i].name })),
		{ results: roundRobin(popular), dateless: true }
	];

	const picked = pickComingSoon(sources, today);
	const known = await knownIds(db, picked);
	const owned = userId ? await ownedKeys(db, userId, known) : new Set<string>();
	return oncePerWork(
		picked
			.filter((r) => !owned.has(keyOf(r)))
			.map((r): ComingSoonItem => ({
				...r,
				mediaId: known.get(keyOf(r)) ?? null,
				release: releaseWhen(r.releaseDate || (r.year ? String(r.year) : null), today, locale)
			}))
	).slice(0, 18);
}
