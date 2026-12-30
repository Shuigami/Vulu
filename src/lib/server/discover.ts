// Home page discovery: provider trending, recommendations from what the user liked,
// and what is popular among Vulu members. Providers are reached through the worker.
import { requestLocale, titleSql } from './titles';
import { and, count, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { messages, type Locale } from '../i18n';
import type { MediaType } from '../labels';
import { dateFormat, dayKey, shortDate } from './calendar';
import type { Db } from './db';
import {
	activityEvents,
	dismissedWorks,
	libraryEntries,
	media,
	mediaExternalIds,
	seasons,
	users
} from './db/schema';
import {
	QUEUES,
	requestCached,
	requestJob,
	type DiscoverJob,
	type PersonOutput,
	type SearchOutput
} from './jobs';
import { listKeys, PROVIDER_OF, tmdbLanguage } from './providers/cache';
import type { Credits, Person, PersonProvider, SearchResult } from './providers/types';
import { visibleTo } from './social';

/** A provider result, linked to the catalogue when Vulu already has it. */
export type DiscoverItem = SearchResult & {
	mediaId: number | null;
	because?: string;
	/** The type of the work it comes from: "Because you read X" for a book or a manga. */
	becauseType?: MediaType;
};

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

/** A provider list, from the cache when it has one (an old one is refreshed behind it). */
export const discover = (db: Db, boss: PgBoss, job: DiscoverJob) =>
	requestCached<SearchResult[]>(
		db,
		boss,
		{ queue: QUEUES.discover, data: job },
		listKeys.discover(job, tmdbLanguage(requestLocale.getStore())),
		() =>
			requestJob<SearchOutput>(
				boss,
				QUEUES.discover,
				job,
				// Open Library takes 10 s to sort its books; they arrive after the page
				job.kind === 'classics' ? 20_000 : undefined
			).then((o) => o.results)
	);

const person = (db: Db, boss: PgBoss, job: { provider: PersonProvider; id: string }) =>
	requestCached<Person | null>(
		db,
		boss,
		{ queue: QUEUES.person, data: job },
		listKeys.person(job.provider, job.id, tmdbLanguage(requestLocale.getStore())),
		() => requestJob<PersonOutput>(boss, QUEUES.person, job).then((o) => o.person)
	);

/** Trending works of one type. */
export const trending = (db: Db, boss: PgBoss, type: MediaType) => shown(db, boss, { type }, 18);

/** The works of one type that most people have seen or read, whatever their year (quick start). */
export const classics = (db: Db, boss: PgBoss, type: MediaType) =>
	shown(db, boss, { type, kind: 'classics' }, 50);

async function shown(db: Db, boss: PgBoss, job: DiscoverJob, limit: number) {
	const list = (await discover(db, boss, job)).filter((r) => !r.isAdult).slice(0, limit);
	const known = await knownIds(db, list);
	return oncePerWork(
		list.map((r): DiscoverItem => ({ ...r, mediaId: known.get(keyOf(r)) ?? null }))
	);
}

/**
 * Merges the recommendations of several liked works: a work recommended from more of them
 * ranks higher, then by its best position. `exclude` holds `provider:externalId` keys; works in
 * `negative` (recommended from works the member dropped or rated low, #176) lose one seed; at
 * most `perSeed` works come from one seed, so a single favourite does not fill the shelf.
 */
export function rankRecommendations(
	lists: { seed: string; results: SearchResult[]; weight?: number; seedType?: MediaType }[],
	exclude: Set<string>,
	limit = 18,
	{ negative = new Set<string>(), perSeed = Infinity } = {}
) {
	const byKey = new Map<
		string,
		{
			result: SearchResult;
			because: string;
			becauseType?: MediaType;
			hits: number;
			best: number;
			top: number;
		}
	>();
	for (const { seed, results, weight = 1, seedType } of lists) {
		results.forEach((result, position) => {
			const key = keyOf(result);
			if (result.isAdult || exclude.has(key)) return;
			const seen = byKey.get(key);
			if (seen) {
				seen.hits += weight;
				seen.best = Math.min(seen.best, position);
				// Named after the seed that weighs most (the one watched last)
				if (weight > seen.top)
					Object.assign(seen, { because: seed, becauseType: seedType, top: weight });
			} else
				byKey.set(key, {
					result,
					because: seed,
					becauseType: seedType,
					hits: weight,
					best: position,
					top: weight
				});
		});
	}
	// A work recommended by a dropped or low-rated one loses as much as one full seed
	const score = (c: { result: SearchResult; hits: number }) =>
		c.hits - (negative.has(keyOf(c.result)) ? 1 : 0);
	const fromSeed = new Map<string, number>();
	return [...byKey.values()]
		.sort((a, b) => score(b) - score(a) || a.best - b.best)
		.filter((c) => {
			const n = fromSeed.get(c.because) ?? 0;
			fromSeed.set(c.because, n + 1);
			return n < perSeed;
		})
		.slice(0, limit)
		.map((c) => ({ ...c.result, because: c.because, becauseType: c.becauseType }));
}

/** A number from a string (FNV-1a), to draw the same seeds all day. */
const hash = (s: string) => {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
};
/** A small PRNG (mulberry32) seeded by `seed`. */
const random = (seed: string) => {
	let a = hash(seed);
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

/**
 * `n` of `candidates` drawn by weight without replacement, the same for the same `seed` (#176:
 * the user and the day, so the shelf changes daily but not between two visits).
 */
export function drawSeeds<T extends { weight: number }>(candidates: T[], n: number, seed: string) {
	const next = random(seed);
	const pool = [...candidates];
	const out: T[] = [];
	while (out.length < n && pool.length) {
		let x = next() * pool.reduce((a, c) => a + c.weight, 0);
		const i = Math.max(
			0,
			pool.findIndex((c) => (x -= c.weight) < 0)
		);
		out.push(...pool.splice(i, 1));
	}
	return out;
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

/** Works the user set aside with "Not for me" (#176), as `provider:externalId` keys. */
export async function dismissedKeys(db: Db, userId: string) {
	const rows = await db
		.select({ provider: dismissedWorks.provider, externalId: dismissedWorks.externalId })
		.from(dismissedWorks)
		.where(eq(dismissedWorks.userId, userId));
	return new Set(rows.map(keyOf));
}

/**
 * When the member last watched or read a work: their latest own event on it (imports left out),
 * else the entry's last change.
 */
export const lastSeenSql = sql<Date>`coalesce((select max(a.occurred_at) from ${activityEvents} a
	where a.user_id = ${libraryEntries.userId} and a.media_id = ${libraryEntries.mediaId}
	and a.source <> 'import'), ${libraryEntries.updatedAt})`;

/** Halves every two weeks: what was watched last week counts far more than last year. */
const HALF_LIFE_DAYS = 14;

/**
 * A seed's weight (#176): mostly how recently it was watched, then how much it was liked
 * (favourite, score), so recent viewing leads and old favourites still come back now and then.
 */
export function seedWeight(
	e: { lastSeen: Date; isFavorite: boolean; score: number | null },
	now = new Date()
) {
	const days = Math.max(0, (now.getTime() - e.lastSeen.getTime()) / 864e5);
	const liked = e.isFavorite
		? 1.5
		: e.score === null
			? 1
			: e.score >= 85
				? 1.4
				: e.score >= 70
					? 1.2
					: 0.8;
	return liked * 0.5 ** (days / HALF_LIFE_DAYS);
}
// Cached a day each: one TMDB request per seed, AniList's grouped into one
const SEEDS = 20;
/** Of them, the works watched last, always in. */
const RECENT_SEEDS = 10;

/**
 * The seeds of the day (#176): the works watched last, then others drawn by weight (recent
 * viewing first, liked ones more), the same all day.
 */
export function pickSeeds<T extends { lastSeen: Date; weight: number }>(
	candidates: T[],
	seed: string
) {
	const recent = [...candidates]
		.sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime())
		.slice(0, RECENT_SEEDS);
	const rest = candidates.filter((c) => !recent.includes(c));
	return [...recent, ...drawSeeds(rest, SEEDS - recent.length, seed)];
}

/**
 * "Picked for you" (#176): the recommendations of the works the member watched last and of a
 * few others drawn each day (`pickSeeds`), weighted by how recently each was watched; lowered
 * when works they dropped or rated low recommend them too, at most 4 per seed, without works
 * they have or set aside. Books have none (Open Library has no recommendations).
 *
 * Two lists for `StreamedShelf`: the full one, and what had arrived after `EARLY_MS` when some
 * provider is slower than that (else empty).
 */
export function recommendations(
	db: Db,
	boss: Promise<PgBoss>,
	userId: string,
	now = new Date()
): Promise<DiscoverItem[]>[] {
	const asked = boss.then((b) => askSeeds(db, b, userId, now));
	return [
		asked.then(async ({ all, rank }) => {
			await all;
			return rank();
		}),
		asked.then(async ({ all, rank }) => {
			const late = new Promise<boolean>((r) => setTimeout(r, EARLY_MS, true));
			return (await Promise.race([all.then(() => false), late])) ? rank() : [];
		})
	];
}
const EARLY_MS = 1500;

/** Asks for the seeds' recommendations: `all` once answered, `rank` the shelf from those so far. */
async function askSeeds(db: Db, boss: PgBoss, userId: string, now: Date) {
	const seedOf = {
		title: titleSql(),
		type: media.type,
		externalId: mediaExternalIds.externalId
	};
	const from = () =>
		db
			.select({
				...seedOf,
				isFavorite: libraryEntries.isFavorite,
				score: libraryEntries.score,
				lastSeen: lastSeenSql.mapWith((v) => new Date(v))
			})
			.from(libraryEntries)
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.innerJoin(
				mediaExternalIds,
				and(eq(mediaExternalIds.mediaId, media.id), eq(mediaExternalIds.isPrimary, true))
			);
	const [candidates, disliked] = await Promise.all([
		from()
			.where(
				and(
					eq(libraryEntries.userId, userId),
					ne(media.type, 'book'),
					or(
						eq(libraryEntries.isFavorite, true),
						gte(libraryEntries.score, 70),
						and(
							inArray(libraryEntries.status, ['completed', 'in_progress']),
							or(isNull(libraryEntries.score), gte(libraryEntries.score, 60))
						)
					)
				)
			)
			.orderBy(desc(lastSeenSql))
			.limit(60),
		from()
			.where(
				and(
					eq(libraryEntries.userId, userId),
					ne(media.type, 'book'),
					or(eq(libraryEntries.status, 'dropped'), lte(libraryEntries.score, 40))
				)
			)
			.orderBy(desc(lastSeenSql))
			.limit(2)
	]);
	const seeds = pickSeeds(
		candidates.map((c) => ({ ...c, weight: seedWeight(c, now) })),
		`${userId}:${dayKey(now)}`
	);
	// Each list is filled as its answer comes, left empty when it fails
	const ask = (list: { type: MediaType; externalId: string }[]) => {
		const results: SearchResult[][] = list.map(() => []);
		const all = Promise.allSettled(
			list.map(async (s, i) => {
				results[i] = await discover(db, boss, { type: s.type, externalId: s.externalId });
			})
		);
		return { results, all };
	};
	const liked = ask(seeds);
	const bad = ask(disliked);
	const rank = () => rankSeeds(db, userId, seeds, liked.results, bad.results);
	return { all: Promise.all([liked.all, bad.all]), rank };
}

async function rankSeeds(
	db: Db,
	userId: string,
	seeds: { title: string; type: MediaType; weight: number }[],
	liked: SearchResult[][],
	bad: SearchResult[][]
) {
	// The seed watched last counts 1, the others in proportion
	const top = Math.max(...seeds.map((s) => s.weight));
	const lists = seeds.map((s, i) => ({
		seed: s.title,
		seedType: s.type,
		results: liked[i],
		weight: top > 0 ? s.weight / top : 1
	}));
	const negative = new Set(bad.flat().map(keyOf));

	// Leave out what the user already has, or set aside
	const known = await knownIds(
		db,
		lists.flatMap((l) => l.results)
	);
	const [owned, dismissed] = await Promise.all([
		ownedKeys(db, userId, known),
		dismissedKeys(db, userId)
	]);
	return oncePerWork(
		rankRecommendations(lists, new Set([...owned, ...dismissed]), 18, {
			negative,
			perSeed: 4
		}).map((r): DiscoverItem => ({
			...r,
			mediaId: known.get(keyOf(r)) ?? null
		}))
	);
}

/** Works with the most members active on them this week (imports left out). */
export function popularOnVulu(db: Db, viewerId: string, limit = 12, types?: MediaType[]) {
	const members = sql<number>`count(distinct ${activityEvents.userId})::int`;
	return db
		.select({
			mediaId: media.id,
			title: titleSql(),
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
				types && inArray(media.type, types),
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
 *
 * One list per source, best first, for `StreamedShelf`: Open Library often takes 5 s or more, and
 * must not hold the others.
 */
export function comingSoon(
	db: Db,
	boss: Promise<PgBoss>,
	userId: string | null,
	locale: Locale
): Promise<ComingSoonItem[]>[] {
	const today = dayKey(new Date());
	const seeds = comingSoonSeeds(db, userId);
	const shelf = async (sources: Source[]) => {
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
	};
	const none = () => [] as SearchResult[];
	const sequels = async () => {
		const [b, { sequelSeeds }] = await Promise.all([boss, seeds]);
		return shelf(
			await Promise.all(
				sequelSeeds.map(async (w) => ({
					results: await discover(db, b, {
						type: w.type,
						externalId: w.externalId,
						kind: 'sequels'
					}).catch(none),
					dateless: true,
					sequelOf: w.title
				}))
			)
		);
	};
	const works = async (books: boolean) => {
		const [b, { makers }] = await Promise.all([boss, seeds]);
		return shelf(
			await Promise.all(
				makers
					.filter((p) => (p.provider === 'openlibrary') === books)
					.map(async (p) => ({
						results: await person(db, b, { provider: p.provider, id: p.id })
							.then((found) => found?.works ?? [])
							.catch(none),
						// Undated works on someone's page may be old ones the provider never dated
						dateless: false,
						by: p.name
					}))
			)
		);
	};
	const popular = async () => {
		const [b, { upcomingTypes }] = await Promise.all([boss, seeds]);
		const lists = await Promise.all(
			upcomingTypes.map((type) => discover(db, b, { type, kind: 'upcoming' }).catch(none))
		);
		return shelf([{ results: roundRobin(lists), dateless: true }]);
	};
	return [sequels(), works(false), works(true), popular()];
}

/** What "Coming soon" starts from: the member's liked works, the people behind them, their types. */
async function comingSoonSeeds(db: Db, userId: string | null) {
	const liked = userId
		? await db
				.select({
					title: titleSql(),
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
				const provider = PROVIDER_OF[w.type];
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
	return { sequelSeeds, makers, upcomingTypes };
}
