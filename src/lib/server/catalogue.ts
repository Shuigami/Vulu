// Catalogue feeding: provider search, import, episodes and refresh, run by the worker
// (only it calls the APIs).
import {
	and,
	asc,
	desc,
	eq,
	gt,
	inArray,
	isNotNull,
	isNull,
	lt,
	notInArray,
	or,
	sql
} from 'drizzle-orm';
import type { Db } from './db';
import {
	episodes,
	libraryEntries,
	media,
	mediaExternalIds,
	mediaTitles,
	seasons
} from './db/schema';
import { createAniListClient, type AniListClient } from './providers/anilist';
import { cached, cacheName, DAY, listKeys } from './providers/cache';
import type { BookSeries } from '../book-titles';
import { setEpisodeMinutes } from './library';
import { QUEUES, type DiscoverJob, type RefreshListJob } from './jobs';
import { localWork } from './titles';
import { mergeBooks } from './book-merge';
import { splitPrequels, seasonCutOff } from './franchises';
import { createBnfClient } from './providers/bnf';
import { BOOKS_VERSION, createBooksClient } from './providers/books';
import { createOpenLibraryClient } from './providers/openlibrary';
import { createTmdbClient } from './providers/tmdb';
import type { BasedOn, createWikidataClient } from './providers/wikidata';
import {
	CREDITS_VERSION,
	yearOf,
	type Credits,
	type FranchiseSeason,
	type MediaType,
	type Person,
	type PersonProvider,
	type Provider,
	type ProviderClient,
	type ProviderEpisodes,
	type ProviderMedia,
	type RelatedResult,
	type SearchOptions,
	type SearchResult
} from './providers/types';

/** Source of truth per media type (docs/v1-spec.md), plus the AniList client for list imports. */
export type Providers = Record<MediaType, { name: Provider; client: ProviderClient }> & {
	anilist?: AniListClient;
	/** TMDB's language when not French (#180): lists shown to English pages, never imports. */
	language?: string;
};

/** `anilist`: a client to share, since its rate limit and answers are the same in every language. */
export function createProviders(
	env: { TMDB_API_KEY?: string },
	language?: string,
	anilist = createAniListClient()
): Providers {
	const tmdb: ProviderClient = env.TMDB_API_KEY
		? createTmdbClient({ apiKey: env.TMDB_API_KEY, language })
		: {
				types: ['movie', 'tv'],
				search: () => Promise.reject(new Error('TMDB_API_KEY is not set')),
				get: () => Promise.reject(new Error('TMDB_API_KEY is not set'))
			};
	const books = createBooksClient(
		createOpenLibraryClient(),
		createBnfClient(),
		language?.startsWith('en') ? 'en' : 'fr'
	);
	return {
		movie: { name: 'tmdb', client: tmdb },
		tv: { name: 'tmdb', client: tmdb },
		anime: { name: 'anilist', client: anilist },
		manga: { name: 'anilist', client: anilist },
		book: { name: 'openlibrary', client: books },
		anilist,
		...(language && { language })
	};
}

const normalize = (q: string) => q.trim().toLowerCase().replace(/\s+/g, ' ');

export async function searchProvider(
	db: Db,
	providers: Providers,
	type: MediaType,
	query: string,
	opts: SearchOptions = {}
): Promise<SearchResult[]> {
	const q = normalize(query);
	if (!q) return [];
	const { name, client } = providers[type];
	const key = `${cacheName(name, providers.language)}:search${type === 'book' || type === 'anime' ? '2' : ''}:${type}:${q}${opts.year ? `:${opts.year}` : ''}${opts.english ? ':en' : ''}${opts.keepAnime ? ':anime' : ''}`;
	// Books come from two catalogues: an answer missing one of them is asked again next time
	// (nor a quick one, though it may be answered by the full one kept)
	const keep = (r: SearchResult[]) => !opts.quick && !(r as { partial?: boolean }).partial;
	return (await cached(db, key, DAY, () => client.search(q, type, opts), { keep })) ?? [];
}

/**
 * Trending works of a type, or recommendations for one work with `externalId`; `upcoming` and
 * `sequels` (#166) likewise. Cached a day.
 */
export async function discoverProvider(
	db: Db,
	providers: Providers,
	job: DiscoverJob
): Promise<SearchResult[]> {
	const { type, externalId, kind } = job;
	const { client } = providers[type];
	const id = externalId ?? '';
	const compute =
		kind === 'upcoming'
			? client.upcoming && (() => client.upcoming!(type))
			: kind === 'classics'
				? client.classics && (() => client.classics!(type))
				: kind === 'sequels'
					? client.sequels && (() => client.sequels!(id, type))
					: externalId
						? client.recommendations && (() => client.recommendations!(id, type))
						: client.trending && (() => client.trending!(type));
	if (!compute) return [];
	return (await cached(db, listKeys.discover(job, providers.language), DAY, compute)) ?? [];
}

/** A provider's full answer as a light result (for cards). */
const briefOf = (p: ProviderMedia): SearchResult => ({
	provider: p.externalIds[0].provider,
	externalId: p.externalIds[0].externalId,
	type: p.media.type,
	title: p.media.title,
	originalTitle: p.media.originalTitle ?? null,
	year: yearOf(p.media.startDate),
	posterUrl: p.media.posterUrl ?? null,
	isAdult: p.media.isAdult ?? false
});

/**
 * Wikidata's links (#173) as cards: works in the catalogue from it, the others from their
 * provider (one `get` each). shortcut: anime and manga not in the catalogue are left out (an
 * AniList `get` walks a whole franchise; AniList relations cover most of them anyway).
 */
async function resolveBasedOn(db: Db, providers: Providers, links: BasedOn[]) {
	const out: RelatedResult[] = [];
	for (const { relation, type, id } of links) {
		const { name, client } = providers[type];
		const [known] = await db
			.select({
				title: media.title,
				originalTitle: media.originalTitle,
				startDate: media.startDate,
				posterUrl: media.posterUrl,
				isAdult: media.isAdult
			})
			.from(mediaExternalIds)
			.innerJoin(media, eq(media.id, mediaExternalIds.mediaId))
			.where(and(eq(mediaExternalIds.provider, name), eq(mediaExternalIds.externalId, id)));
		if (known) {
			const { startDate, ...rest } = known;
			out.push({
				provider: name,
				externalId: id,
				type,
				year: yearOf(startDate),
				...rest,
				relation
			});
		} else if (type !== 'anime' && type !== 'manga') {
			const found = await client.get(id, type, { quick: type === 'book' }).catch(() => null);
			if (found) out.push({ ...briefOf(found), relation });
		}
	}
	return out;
}

/** The country whose streaming offers are shown (#183). */
// shortcut: France for everyone (French audience); add users.country when needed.
const WATCH_COUNTRY = 'FR';

/**
 * Where to watch a catalogue work (#183), from TMDB (JustWatch's data): movies and shows by
 * their id, anime through the TMDB show they were matched to. Cached a day; null when unknown.
 */
export async function watchProvider(db: Db, providers: Providers, mediaId: number) {
	const [work] = await db
		.select({ type: media.type, extra: media.extra, externalId: mediaExternalIds.externalId })
		.from(media)
		.leftJoin(
			mediaExternalIds,
			and(
				eq(mediaExternalIds.mediaId, media.id),
				eq(mediaExternalIds.provider, 'tmdb'),
				eq(mediaExternalIds.isPrimary, true)
			)
		)
		.where(eq(media.id, mediaId));
	if (!work) return null;
	const tmdbId =
		work.type === 'anime' ? (work.extra as { tmdbId?: number }).tmdbId : work.externalId;
	const type = work.type === 'movie' ? 'movie' : 'tv';
	const tmdb = providers.movie.client;
	if (!tmdbId || work.type === 'manga' || work.type === 'book' || !tmdb.watch) return null;
	return cached(db, `tmdb:watch:${type}:${tmdbId}:${WATCH_COUNTRY}`, DAY, () =>
		tmdb.watch!(String(tmdbId), type, WATCH_COUNTRY)
	);
}

/**
 * Works related to a catalogue work (#173): its provider's relations (a film's saga, AniList
 * relations of every season) and Wikidata's "based on" links across types (a film's novel).
 * Cached a day; a Wikidata failure only loses its links.
 */
export async function relatedProvider(
	db: Db,
	providers: Providers,
	wikidata: ReturnType<typeof createWikidataClient>,
	mediaId: number
): Promise<RelatedResult[]> {
	const [work] = await db
		.select({ type: media.type, extra: media.extra })
		.from(media)
		.where(eq(media.id, mediaId));
	const [primary] = await db
		.select({ provider: mediaExternalIds.provider, externalId: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.where(and(eq(mediaExternalIds.mediaId, mediaId), eq(mediaExternalIds.isPrimary, true)));
	if (!work || !primary) return [];
	const { name, client } = providers[work.type];
	// A book's series (its other volumes) comes from its name, whatever id the book has
	const series = work.type === 'book' ? (work.extra.series as BookSeries | null) : null;
	const author = (work.extra.authors as string[] | undefined)?.[0];
	if (primary.provider !== name && !series) return [];
	const seasonIds =
		work.type === 'anime'
			? (
					await db
						.select({ id: seasons.anilistId })
						.from(seasons)
						.where(and(eq(seasons.mediaId, mediaId), isNotNull(seasons.anilistId)))
				).map((s) => s.id!)
			: [];
	const ids = [...new Set([primary.externalId, ...seasonIds])];
	const key = listKeys.related(work.type, primary.externalId, providers.language, !!series);
	return (
		(await cached(db, key, DAY, async () => {
			const [own, links] = await Promise.all([
				series && author && client.volumes
					? client.volumes(series, author).catch((err) => {
							console.warn(`[related] volumes of ${series.name} failed`, err);
							return [];
						})
					: client.related
						? client.related(ids, work.type)
						: [],
				wikidata.basedOn(work.type, primary.externalId).catch((err) => {
					console.warn(`[related] Wikidata for media ${mediaId} failed`, err);
					return [];
				})
			]);
			return [...own, ...(await resolveBasedOn(db, providers, links.slice(0, 8)))];
		})) ?? []
	);
}

/** Someone's page (#159), from the provider that knows them (cached a day). */
export async function personProvider(
	db: Db,
	providers: Providers,
	provider: PersonProvider,
	id: string
): Promise<Person | null> {
	const client = { tmdb: providers.movie, anilist: providers.anime, openlibrary: providers.book }[
		provider
	].client;
	if (!client.person) return null;
	return cached(db, listKeys.person(provider, id, providers.language), DAY, () =>
		client.person!(id)
	);
}

/** Fetches an expired list again (nothing to do when another job did). */
export async function refreshList(
	db: Db,
	providers: Providers,
	wikidata: ReturnType<typeof createWikidataClient>,
	{ queue, data }: RefreshListJob
) {
	if (queue === QUEUES.discover) await discoverProvider(db, providers, data);
	else if (queue === QUEUES.person) await personProvider(db, providers, data.provider, data.id);
	else await relatedProvider(db, providers, wikidata, data.mediaId);
}

/**
 * The editions of a book (#168), under every record it has at Open Library and at the BnF.
 * Cached a day like every provider answer.
 */
export async function editionsProvider(db: Db, providers: Providers, mediaId: number) {
	const client = providers.book.client;
	const [work] = await db
		.select({ title: media.title, extra: media.extra })
		.from(media)
		.where(and(eq(media.id, mediaId), eq(media.type, 'book')));
	if (!work || !client.bookEditions) return null;
	const ids = await db
		.select({ provider: mediaExternalIds.provider, externalId: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.where(eq(mediaExternalIds.mediaId, mediaId))
		.orderBy(desc(mediaExternalIds.isPrimary));
	const of = (provider: Provider) =>
		ids.filter((i) => i.provider === provider).map((i) => i.externalId);
	const workIds = of('openlibrary').slice(0, 6);
	const isbns = of('isbn13');
	if (!workIds.length && !isbns.length) return null;
	// Its records change when it is gathered: another list then
	const key = `${workIds.join('+') || isbns[0]}:${isbns.length}`;
	return cached(db, `openlibrary:editions2:${key}`, DAY, () =>
		client.bookEditions!({
			workIds,
			isbns,
			title: localWork(work, 'fr').title,
			author: (work.extra.authors as string[] | undefined)?.[0] ?? null
		})
	);
}

/**
 * An episode's full credits (#160): TMDB's, regulars included, stored on the episode. Only TV
 * shows: anime episodes are numbered across TMDB seasons, not by them. Returns whether stored.
 */
export async function syncEpisodeCredits(db: Db, providers: Providers, episodeId: number) {
	const [row] = await db
		.select({
			type: media.type,
			showId: mediaExternalIds.externalId,
			season: seasons.number,
			number: episodes.number
		})
		.from(episodes)
		.innerJoin(media, eq(media.id, episodes.mediaId))
		.innerJoin(seasons, eq(seasons.id, episodes.seasonId))
		.innerJoin(
			mediaExternalIds,
			and(
				eq(mediaExternalIds.mediaId, media.id),
				eq(mediaExternalIds.isPrimary, true),
				eq(mediaExternalIds.provider, 'tmdb')
			)
		)
		.where(and(eq(episodes.id, episodeId), eq(media.type, 'tv')));
	const client = providers.tv.client;
	if (!row || !client.episodeCredits) return false;
	const { showId, season, number } = row;
	const credits = await cached(db, `tmdb:episode-credits:${showId}:${season}:${number}`, DAY, () =>
		client.episodeCredits!(showId, season, number)
	);
	if (!credits) return false;
	await db.update(episodes).set({ credits }).where(eq(episodes.id, episodeId));
	return true;
}

/**
 * Fetches a media from its provider and stores it; returns its id, or null if the provider
 * does not know it. `refresh` bypasses the cache (daily refresh of airing media); `quick` only
 * takes what a new book needs to open its page (the worker gathers the rest right after).
 */
export async function importMedia(
	db: Db,
	providers: Providers,
	type: MediaType,
	externalId: string,
	{ quick = false, ...opts }: { refresh?: boolean; quick?: boolean } = {}
): Promise<number | null> {
	const { name, client } = providers[type];
	const data = await cached(
		db,
		`${name}:media${type === 'book' ? (quick ? '2q' : '2') : type === 'anime' ? '2' : ''}:${type}:${externalId}`,
		DAY,
		() => client.get(externalId, type, { quick }),
		opts
	);
	if (!data) return null;
	if (type === 'anime' && data.seasons) {
		// Stored when a later prequel was its first season: the series keeps the work and what
		// members did with it, the prequel becomes a work of its own
		const main = await seasonCutOff(db, data);
		if (main) await importMedia(db, providers, type, main, opts);
		await splitPrequels(db, data);
	}
	const mediaId = await upsertMedia(db, data);
	// Works stored under another record of the same book join it
	if (type === 'book' && !quick) await mergeBooks(db, mediaId, data.externalIds);
	return mediaId;
}

/** Whether a book was gathered in the last minutes: its page and the worker both ask for it. */
export async function gatheredJustNow(db: Db, provider: Provider, externalId: string) {
	const [row] = await db
		.select({ id: media.id })
		.from(mediaExternalIds)
		.innerJoin(media, eq(media.id, mediaExternalIds.mediaId))
		.where(
			and(
				eq(mediaExternalIds.provider, provider),
				eq(mediaExternalIds.externalId, externalId),
				eq(media.type, 'book'),
				sql`${media.extra} ->> 'books' = ${String(BOOKS_VERSION)}`,
				sql`${media.lastSyncedAt} > now() - interval '10 minutes'`
			)
		);
	return row?.id ?? null;
}

/** Whether a book still misses what both catalogues know of it (books.ts). */
export async function isBookToGather(db: Db, mediaId: number) {
	const [row] = await db
		.select({ extra: media.extra })
		.from(media)
		.where(and(eq(media.id, mediaId), eq(media.type, 'book')));
	return !!row && row.extra.books !== BOOKS_VERSION;
}

/** Inserts or refreshes a media, matched on its primary external id. */
export function upsertMedia(db: Db, data: ProviderMedia): Promise<number> {
	const [primary, ...others] = data.externalIds;
	const values = { ...data.media, lastSyncedAt: new Date() };
	return db.transaction(async (tx) => {
		// Serializes concurrent imports of the same work, so it is never created twice
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext(${`${primary.provider}:${primary.externalId}`}))`
		);
		const [existing] = await tx
			.select({ id: mediaExternalIds.mediaId })
			.from(mediaExternalIds)
			.where(
				and(
					eq(mediaExternalIds.provider, primary.provider),
					eq(mediaExternalIds.externalId, primary.externalId)
				)
			);

		let mediaId: number;
		if (existing) {
			mediaId = existing.id;
			// A brief answer knows less than what is stored
			if (data.brief) return mediaId;
			// Merged, so keys Vulu adds (the TMDB match of an anime) survive refreshes
			const extra = sql`${media.extra} || ${JSON.stringify(values.extra ?? {})}::jsonb`;
			await tx
				.update(media)
				.set({ ...values, extra })
				.where(eq(media.id, mediaId));
		} else {
			[{ id: mediaId }] = await tx.insert(media).values(values).returning({ id: media.id });
			await tx.insert(mediaExternalIds).values({ mediaId, ...primary, isPrimary: true });
		}
		// Secondary ids may already belong to another media (e.g. a TMDB entry of the same anime): keep theirs.
		if (others.length) {
			await tx
				.insert(mediaExternalIds)
				.values(others.map((id) => ({ mediaId, ...id })))
				.onConflictDoNothing();
		}
		if (data.titles.length) {
			await tx
				.insert(mediaTitles)
				.values(data.titles.map((t) => ({ mediaId, ...t })))
				.onConflictDoNothing();
		}
		// Anime franchise: one season per AniList entry; their episodes come with syncEpisodes
		if (data.seasons?.length) {
			await tx
				.insert(seasons)
				.values(data.seasons.map((s) => ({ mediaId, ...s })))
				.onConflictDoUpdate({
					target: [seasons.mediaId, seasons.number],
					set: {
						anilistId: sql`excluded.anilist_id`,
						title: sql`excluded.title`,
						airDate: sql`excluded.air_date`,
						status: sql`excluded.status`,
						episodeCount: sql`excluded.episode_count`,
						posterUrl: sql`excluded.poster_url`
					}
				});
			await tx
				.delete(seasons)
				.where(and(eq(seasons.mediaId, mediaId), gt(seasons.number, data.seasons.length)));
		}
		return mediaId;
	});
}

/** Types whose episodes are synced (calendar, runtime). */
export const hasEpisodes = (type: MediaType) => type === 'tv' || type === 'anime';

/** Fetches seasons and episodes of a TV show or anime and stores them; returns the episode count. */
export async function syncEpisodes(
	db: Db,
	providers: Providers,
	mediaId: number
): Promise<number | null> {
	const [row] = await db
		.select({
			type: media.type,
			provider: mediaExternalIds.provider,
			externalId: mediaExternalIds.externalId,
			startDate: media.startDate,
			totalUnits: media.totalUnits,
			runtimeMinutes: media.runtimeMinutes,
			extra: media.extra
		})
		.from(media)
		.innerJoin(
			mediaExternalIds,
			and(eq(mediaExternalIds.mediaId, media.id), eq(mediaExternalIds.isPrimary, true))
		)
		.where(eq(media.id, mediaId));
	if (!row || !hasEpisodes(row.type)) return null;
	const { name, client } = providers[row.type];
	if (row.provider !== name || !client.episodes) return null;
	if (row.type === 'anime') {
		const list = await db
			.select({
				number: seasons.number,
				anilistId: seasons.anilistId,
				title: seasons.title,
				airDate: seasons.airDate,
				status: seasons.status,
				episodeCount: seasons.episodeCount,
				posterUrl: seasons.posterUrl
			})
			.from(seasons)
			.where(and(eq(seasons.mediaId, mediaId), isNotNull(seasons.anilistId)))
			.orderBy(asc(seasons.number));
		if (list.length)
			return storeEpisodes(db, mediaId, await franchiseEpisodes(db, providers, mediaId, row, list));
	}
	const data = await client.episodes(row.externalId, row.type);
	if (!data) return null;
	if (row.type === 'anime' && row.extra.format !== 'MOVIE' && row.startDate) {
		try {
			const show = await tmdbAnimeShow(db, providers, mediaId, {
				...row,
				startDate: row.startDate
			});
			const full = show && matchAnimeEpisodes(show, row.startDate, row.totalUnits);
			if (full) data.episodes = mergeSchedule(full, data.episodes);
		} catch (err) {
			// TMDB is a complement: without it the AniList schedule is still stored
			console.warn(`[episodes] TMDB episodes for anime ${mediaId} failed`, err);
		}
	}
	return storeEpisodes(db, mediaId, data);
}

type FranchiseRow = Omit<FranchiseSeason, 'anilistId'> & { anilistId: string | null };

/**
 * Episodes of an anime franchise, season by season (docs/franchises-anime.md): numbered from
 * AniList's counts, with TMDB titles, synopses and stills where a season lines up with the TMDB
 * show, and AniList's exact times for scheduled ones. Absolute numbers run across seasons.
 */
async function franchiseEpisodes(
	db: Db,
	providers: Providers,
	mediaId: number,
	franchise: { runtimeMinutes: number | null; extra: Record<string, unknown> },
	list: FranchiseRow[]
): Promise<ProviderEpisodes> {
	const airing = list.filter((s) => s.status === 'releasing' || s.status === 'announced');
	const schedules =
		airing.length && providers.anilist
			? await providers.anilist.schedules(airing.map((s) => s.anilistId!))
			: new Map<string, { episode: number; airingAt: number }[]>();
	let show: ProviderEpisodes['episodes'] | null = null;
	const first = list[0];
	if (first.airDate) {
		try {
			show = await tmdbAnimeShow(db, providers, mediaId, {
				startDate: first.airDate,
				totalUnits: first.episodeCount,
				extra: franchise.extra
			});
		} catch (err) {
			// TMDB is a complement: without it, episodes are numbered from AniList alone
			console.warn(`[episodes] TMDB episodes for anime ${mediaId} failed`, err);
		}
	}

	const episodes: ProviderEpisodes['episodes'] = [];
	let absolute = 0;
	for (const s of list) {
		const tmdb = new Map(
			((show && s.airDate && matchAnimeEpisodes(show, s.airDate, s.episodeCount)) || []).map(
				(e) => [e.number, e]
			)
		);
		const schedule = new Map(
			(schedules.get(s.anilistId!) ?? []).map((n) => [n.episode, new Date(n.airingAt * 1000)])
		);
		// A finished season has its count; an airing one goes as far as TMDB or the schedule
		const known = Math.max(tmdb.size, ...schedule.keys(), 0);
		const count =
			s.status === 'releasing' || s.status === 'announced'
				? Math.min(known, s.episodeCount ?? known)
				: (s.episodeCount ?? known);
		for (let n = 1; n <= count; n++) {
			const t = tmdb.get(n);
			episodes.push({
				seasonNumber: s.number,
				number: n,
				absoluteNumber: absolute + n,
				title: t?.title ?? null,
				airDate: schedule.get(n) ?? t?.airDate ?? null,
				runtimeMinutes: t?.runtimeMinutes ?? franchise.runtimeMinutes,
				overview: t?.overview ?? null,
				stillUrl: t?.stillUrl ?? null
			});
		}
		absolute += count;
	}
	return { upcomingOnly: false, seasons: list, episodes };
}

/**
 * Every episode of the TMDB show of an anime (titles, synopses, stills), which AniList does not
 * have; the show is checked by an episode aired on the anime's start date. The match is stored in
 * `extra.tmdbId` (set it by hand to fix a wrong one): one TMDB show spans several AniList entries,
 * so it cannot be an external id. Null when nothing matches for sure.
 */
async function tmdbAnimeShow(
	db: Db,
	providers: Providers,
	mediaId: number,
	anime: { startDate: string; totalUnits: number | null; extra: Record<string, unknown> }
): Promise<ProviderEpisodes['episodes'] | null> {
	const tmdb = providers.tv.client;
	if (!tmdb.episodes) return null;
	const tried = new Set<string>();
	const known = anime.extra.tmdbId;
	const attempt = async (id: string) => {
		tried.add(id);
		const show = await tmdb.episodes!(id, 'tv');
		if (!show) return null;
		const matched = matchAnimeEpisodes(show.episodes, anime.startDate, anime.totalUnits);
		// The match, with the show's French synopsis: AniList only has English ones
		if (matched || id === known)
			await db
				.update(media)
				.set({
					extra: sql`${media.extra} || ${JSON.stringify({
						tmdbId: id,
						i18n: { fr: show.overview ? { overview: show.overview } : {} }
					})}::jsonb`
				})
				.where(eq(media.id, mediaId));
		return matched ? show.episodes : null;
	};
	if (typeof known === 'string') return attempt(known);

	const titles = await db
		.select({ title: mediaTitles.title })
		.from(mediaTitles)
		.where(and(eq(mediaTitles.mediaId, mediaId), inArray(mediaTitles.locale, ['en', 'ja-Latn'])));
	// Sequels are searched without their marker ("Season 2", ": Part 2") if the full title fails
	const base = (t: string) =>
		t
			.replace(/\b(season|part|cour)\s*\d+\b|\b\d+(st|nd|rd|th)\s+season\b/gi, '')
			.split(':')[0]
			.trim();
	const queries = new Set([...titles.map((t) => t.title), ...titles.map((t) => base(t.title))]);
	const year = yearOf(anime.startDate)!;
	for (const q of queries) {
		if (!q) continue;
		const results = await searchProvider(db, providers, 'tv', q, { keepAnime: true });
		// A sequel belongs to a show that started the same year or before
		const ids = results
			.filter((r) => r.anime && r.year && r.year <= year && !tried.has(r.externalId))
			.slice(0, 2)
			.map((r) => r.externalId);
		for (const id of ids) {
			if (tried.size >= 3) break;
			const found = await attempt(id);
			if (found) return found;
		}
	}
	// Tried: pages stop queueing syncs for it; the daily refresh of airing anime still retries
	await db
		.update(media)
		.set({ extra: sql`${media.extra} || '{"tmdbId": null}'::jsonb` })
		.where(eq(media.id, mediaId));
	return null;
}

const DAY_MS = 86_400_000;

/**
 * The anime's run inside a TMDB show: TMDB seasons rarely follow AniList entries (split cours,
 * one long season), so the TMDB episodes are numbered across seasons and the run starts at the
 * one aired on the anime's start date (two days of slack). Null when no episode aired then.
 */
export function matchAnimeEpisodes(
	tmdb: ProviderEpisodes['episodes'],
	startDate: string,
	total: number | null
): ProviderEpisodes['episodes'] | null {
	const eps = tmdb
		.filter((e) => e.absoluteNumber !== null)
		.sort((a, b) => a.absoluteNumber! - b.absoluteNumber!);
	const start = Date.parse(`${startDate}T00:00:00Z`);
	const time = (e: (typeof eps)[number]) => (e.airDate ? new Date(e.airDate).getTime() : NaN);
	const near = (e: (typeof eps)[number]) => Math.abs(time(e) - start) <= 2 * DAY_MS;
	// shortcut: without an AniList episode count (still airing) every later TMDB episode is taken,
	// which may run into the next AniList entry; cap it if that shows up
	const take = (from: number, count: number | null) =>
		eps.slice(from, count === null ? undefined : from + count);
	let run: ProviderEpisodes['episodes'];
	const first = eps.findIndex(near);
	if (first >= 0) run = take(first, total);
	else {
		// An "episode 0" AniList counts and TMDB files as a special: it opens the run, the
		// numbered episodes of the following week go on
		const zero = tmdb.find((e) => e.absoluteNumber === null && near(e));
		const next = eps.findIndex((e) => time(e) > start && time(e) - start <= 9 * DAY_MS);
		if (!zero || next < 0) return null;
		run = [zero, ...take(next, total === null ? null : total - 1)];
	}
	return run.map((e, i) => ({ ...e, seasonNumber: null, number: i + 1, absoluteNumber: i + 1 }));
}

/** TMDB episodes, with AniList's exact air times; scheduled episodes TMDB lacks are kept. */
export function mergeSchedule(
	full: ProviderEpisodes['episodes'],
	schedule: ProviderEpisodes['episodes']
): ProviderEpisodes['episodes'] {
	const byNumber = new Map(schedule.map((e) => [e.number, e]));
	const numbers = new Set(full.map((e) => e.number));
	return [
		...full.map((e) => ({
			...e,
			airDate: byNumber.get(e.number)?.airDate ?? e.airDate,
			runtimeMinutes: e.runtimeMinutes ?? byNumber.get(e.number)?.runtimeMinutes ?? null
		})),
		...schedule.filter((e) => !numbers.has(e.number))
	];
}

const CHUNK = 500; // keeps each insert well under PostgreSQL's parameter limit

/** Upserts seasons and episodes; with an airing schedule, drops future episodes no longer listed. */
export function storeEpisodes(db: Db, mediaId: number, data: ProviderEpisodes): Promise<number> {
	return db.transaction(async (tx) => {
		const seasonIds = new Map<number, number>();
		if (data.seasons.length) {
			const rows = await tx
				.insert(seasons)
				.values(data.seasons.map((s) => ({ mediaId, ...s })))
				.onConflictDoUpdate({
					target: [seasons.mediaId, seasons.number],
					set: {
						title: sql`excluded.title`,
						airDate: sql`excluded.air_date`,
						episodeCount: sql`excluded.episode_count`,
						posterUrl: sql`excluded.poster_url`
					}
				})
				.returning({ id: seasons.id, number: seasons.number });
			for (const r of rows) seasonIds.set(r.number, r.id);
		}

		const rows = data.episodes.map(({ seasonNumber, ...e }) => ({
			mediaId,
			seasonId: seasonNumber === null ? null : (seasonIds.get(seasonNumber) ?? null),
			...e
		}));
		const set = {
			absoluteNumber: sql`excluded.absolute_number`,
			title: sql`excluded.title`,
			airDate: sql`excluded.air_date`,
			runtimeMinutes: sql`excluded.runtime_minutes`,
			overview: sql`excluded.overview`,
			stillUrl: sql`excluded.still_url`,
			// Full credits fetched on the episode's page (#160) are kept over a season's
			credits: sql`case when ${episodes.credits} ->> 'full' = 'true' then ${episodes.credits}
				else coalesce(excluded.credits, ${episodes.credits}) end`
		};
		const withSeason = rows.filter((r) => r.seasonId !== null);
		const withoutSeason = rows.filter((r) => r.seasonId === null);
		for (let i = 0; i < withSeason.length; i += CHUNK) {
			await tx
				.insert(episodes)
				.values(withSeason.slice(i, i + CHUNK))
				.onConflictDoUpdate({ target: [episodes.seasonId, episodes.number], set });
		}
		for (let i = 0; i < withoutSeason.length; i += CHUNK) {
			await tx
				.insert(episodes)
				.values(withoutSeason.slice(i, i + CHUNK))
				.onConflictDoUpdate({
					target: [episodes.mediaId, episodes.number],
					targetWhere: isNull(episodes.seasonId),
					set
				});
		}

		if (data.upcomingOnly) {
			// Delayed or cancelled episodes leave the schedule: drop them from the calendar
			const listed = withoutSeason.map((e) => e.number);
			await tx
				.delete(episodes)
				.where(
					and(
						eq(episodes.mediaId, mediaId),
						isNull(episodes.seasonId),
						gt(episodes.airDate, new Date()),
						listed.length ? notInArray(episodes.number, listed) : undefined
					)
				);
		}

		// TMDB no longer gives a show-level runtime: use the median episode runtime, without the
		// specials (no absolute number), often clips of a few minutes
		const runtimes = rows
			.filter((e) => e.absoluteNumber !== null)
			.map((e) => e.runtimeMinutes)
			.filter((r): r is number => !!r)
			.sort((a, b) => a - b);
		if (runtimes.length) {
			await tx
				.update(media)
				.set({ runtimeMinutes: runtimes[Math.floor(runtimes.length / 2)] })
				.where(and(eq(media.id, mediaId), isNull(media.runtimeMinutes)));
		}
		// Episodes ticked before their lengths were known had no screen time
		await setEpisodeMinutes(tx, sql`a.media_id = ${mediaId} and a.minutes is null`);
		return rows.length;
	});
}

/**
 * Media to refresh daily: airing or announced, followed by at least one user, and not synced
 * in the last 20 hours (uses media_sync_queue_idx).
 */
export function staleAiringMedia(db: Db, limit = 1000) {
	return db
		.select({
			id: media.id,
			type: media.type,
			provider: mediaExternalIds.provider,
			externalId: mediaExternalIds.externalId
		})
		.from(media)
		.innerJoin(
			mediaExternalIds,
			and(eq(mediaExternalIds.mediaId, media.id), eq(mediaExternalIds.isPrimary, true))
		)
		.where(
			and(
				or(isNull(media.lastSyncedAt), lt(media.lastSyncedAt, sql`now() - interval '20 hours'`)),
				or(
					and(
						inArray(media.status, ['releasing', 'announced']),
						// Followed by someone still interested (#140)
						sql`exists (select 1 from ${libraryEntries} where ${libraryEntries.mediaId} = ${media.id}
							and not ${libraryEntries.notInterested})`
					),
					// Movies whose status disagrees with their release date (#178): out since, or stored
					// as finished from TMDB's status before their release here
					and(
						eq(media.type, 'movie'),
						or(
							and(eq(media.status, 'announced'), sql`${media.startDate} <= current_date`),
							and(eq(media.status, 'finished'), sql`${media.startDate} > current_date`)
						)
					)
				)
			)
		)
		.limit(limit);
}

/**
 * Details to fetch again: credits none yet (#156) or stored before people carried their id (#159),
 * provider ratings never fetched (#165, an empty list once asked).
 */
/** Types with trailers (#184): stored without one, they were never asked. */
const TRAILER_TYPES: MediaType[] = ['movie', 'tv', 'anime'];
export const staleCredits = (extra: Record<string, unknown>, type: MediaType) =>
	((extra.credits as Credits | undefined)?.v ?? 0) < CREDITS_VERSION ||
	!Array.isArray(extra.ratings) ||
	(TRAILER_TYPES.includes(type) && !('trailer' in extra)) ||
	// TMDB works' English title and synopsis (#180)
	((type === 'movie' || type === 'tv') && !('i18n' in extra)) ||
	// Books not gathered yet with their other records, French title and chapters
	(type === 'book' && extra.books !== BOOKS_VERSION);

/**
 * Works stored before credits (#156), their people's ids (#159) or provider ratings (#165), by id after `after`: the backfill walks them once per
 * worker start, so works a provider no longer knows are not fetched again in a loop.
 */
export function mediaWithoutCredits(db: Db, after: number, limit: number) {
	return (
		db
			.select({
				id: media.id,
				type: media.type,
				provider: mediaExternalIds.provider,
				externalId: mediaExternalIds.externalId
			})
			.from(media)
			.innerJoin(
				mediaExternalIds,
				and(eq(mediaExternalIds.mediaId, media.id), eq(mediaExternalIds.isPrimary, true))
			)
			// Stored before people carried their id (#159): version 1
			.where(
				and(
					gt(media.id, after),
					sql`(coalesce((${media.extra} -> 'credits' ->> 'v')::int, 0) < ${CREDITS_VERSION}
						or jsonb_typeof(${media.extra} -> 'ratings') is distinct from 'array'
						or (${media.type} in ('movie', 'tv', 'anime') and not ${media.extra} ? 'trailer')
						or (${media.type} in ('movie', 'tv') and not ${media.extra} ? 'i18n')
						or (${media.type} = 'book' and ${media.extra} ->> 'books' is distinct from ${String(BOOKS_VERSION)}))`
				)
			)
			.orderBy(asc(media.id))
			.limit(limit)
	);
}

/**
 * A user's works whose episodes were never synced, after an import: TV shows and anime still
 * airing first, then finished shows started (TMDB often has no runtime but its episodes').
 */
export async function withoutEpisodes(db: Db, userId: string): Promise<number[]> {
	const rows = await db
		.select({ id: media.id })
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				inArray(media.type, ['tv', 'anime']),
				or(
					inArray(media.status, ['releasing', 'announced']),
					and(eq(media.type, 'tv'), gt(libraryEntries.progress, 0))
				),
				sql`not exists (select 1 from ${episodes} where ${episodes.mediaId} = ${media.id})`
			)
		)
		.orderBy(sql`${media.status} not in ('releasing', 'announced')`, media.id);
	return rows.map((r) => r.id);
}
