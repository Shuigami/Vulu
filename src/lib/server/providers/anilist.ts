// AniList GraphQL API (anime, manga). Public queries need no key.
// https://docs.anilist.co — rate limit 90 requests/minute, lowered to 30 while AniList is degraded
// (X-RateLimit-Limit says 30 in 2026).
import type { ImportItem } from '../imports/types';
import { createRateLimiter, fetchJson, ProviderError, type Fetch, type RateLimiter } from './http';
import {
	CAST_MAX,
	CREDITS_VERSION,
	mergeCrew,
	providerRating,
	newestFirst,
	plainText,
	uniqueTitles,
	yearOf,
	type Credits,
	type CrewRole,
	type FranchiseSeason,
	type MediaType,
	type Person,
	type ProviderClient,
	type ProviderMedia,
	type RelatedResult,
	type RelationKind,
	type SearchResult,
	type Trailer,
	type WatchOption
} from './types';

const URL = 'https://graphql.anilist.co';

type FuzzyDate = { year: number | null; month: number | null; day: number | null } | null;
type AniMedia = {
	trailer?: { id: string; site: string } | null;
	externalLinks?:
		| {
				site: string;
				url: string | null;
				type: string;
				language: string | null;
				icon: string | null;
		  }[]
		| null;
	id: number;
	idMal: number | null;
	type: 'ANIME' | 'MANGA';
	format: string | null;
	status: 'FINISHED' | 'RELEASING' | 'NOT_YET_RELEASED' | 'CANCELLED' | 'HIATUS' | null;
	title: { romaji: string | null; english: string | null; native: string | null };
	synonyms: string[] | null;
	description: string | null;
	startDate: FuzzyDate;
	endDate: FuzzyDate;
	episodes: number | null;
	duration: number | null;
	chapters: number | null;
	volumes: number | null;
	coverImage: { extraLarge: string | null; large: string | null } | null;
	bannerImage: string | null;
	genres: string[] | null;
	isAdult: boolean;
	studios: { nodes: { name: string }[] } | null;
	// `get` only (#165): weighted score (meanScore when too few), members with it in a list
	averageScore?: number | null;
	meanScore?: number | null;
	popularity?: number | null;
	siteUrl?: string | null;
	// `get` only (#156)
	staff?: { edges: { role: string; node: AniPerson }[] };
	characters?: { edges: { node: AniPerson; voiceActors: AniPerson[] }[] };
	relations?: {
		edges: {
			relationType: string;
			node: Related;
		}[];
	};
};

type Related = {
	id: number;
	format: string | null;
	startDate?: FuzzyDate;
	popularity?: number | null;
};

type AniPerson = {
	id: number;
	name: { full: string | null };
	image: { medium: string | null } | null;
};

// Staff roles kept (exact AniList strings: "Director (ep 3)" or "Art (assistant)" are someone else)
const STAFF_ROLES: Record<string, CrewRole[]> = {
	'Original Creator': ['creator'],
	'Original Story': ['creator'],
	'Story & Art': ['story', 'art'],
	Story: ['story'],
	Art: ['art'],
	Director: ['director'],
	'Series Composition': ['writer'],
	Music: ['music']
};
const PERSON = 'id name { full } image { medium }';
const CREDIT_FIELDS = `staff(sort: [RELEVANCE, ID], perPage: 25) { edges { role node { ${PERSON} } } }
  characters(sort: [ROLE, RELEVANCE, ID], perPage: ${CAST_MAX}) {
    edges { node { ${PERSON} } voiceActors(language: JAPANESE, sort: [RELEVANCE, ID]) { ${PERSON} } }
  }`;

// AniList answers a "no image" picture (…/medium/default.jpg) for people without a photo
const realPhoto = (url: string | null | undefined) =>
	url && !/\/default\.\w+$/.test(url) ? url : null;
const photo = (p: AniPerson) => realPhoto(p.image?.medium);

function credits(m: AniMedia): Credits {
	const crew = (m.staff?.edges ?? []).flatMap((e) =>
		e.node.name.full
			? (STAFF_ROLES[e.role] ?? []).map((role) => ({
					id: String(e.node.id),
					name: e.node.name.full!,
					image: photo(e.node),
					role
				}))
			: []
	);
	const cast = (m.characters?.edges ?? []).flatMap((e) =>
		e.node.name.full
			? [
					{
						// The character's row opens their voice actor's page (#159)
						...(e.voiceActors[0] && { id: String(e.voiceActors[0].id) }),
						name: e.node.name.full,
						image: photo(e.node),
						role: e.voiceActors[0]?.name.full ?? null
					}
				]
			: []
	);
	return { v: CREDITS_VERSION, crew: mergeCrew(crew), cast };
}

const FIELDS = `id idMal type format status title { romaji english native } synonyms
  startDate { year month day } coverImage { extraLarge large } isAdult popularity`;
// Search (#179): the relations that say whether a result is a later season or a special
const RELATED_FIELDS =
	'relations { edges { relationType node { id format popularity startDate { year month day } } } }';
const SEARCH_FIELDS = `${FIELDS} ${RELATED_FIELDS}`;
const DETAIL_FIELDS = `${FIELDS} description(asHtml: false) endDate { year month day }
  episodes duration chapters volumes bannerImage genres studios(isMain: true) { nodes { name } }
  averageScore meanScore siteUrl trailer { id site }
  externalLinks { site url type language icon }`;

type ListCollection = {
	hasNextChunk: boolean;
	lists: {
		isCustomList: boolean;
		entries: {
			status: keyof typeof LIST_STATUS;
			score: number | null;
			progress: number | null;
			progressVolumes: number | null;
			repeat: number | null;
			notes: string | null;
			startedAt: FuzzyDate;
			completedAt: FuzzyDate;
			media: AniMedia;
		}[];
	}[];
};

const LIST_STATUS = {
	CURRENT: 'in_progress',
	REPEATING: 'in_progress',
	PLANNING: 'planned',
	COMPLETED: 'completed',
	PAUSED: 'paused',
	DROPPED: 'dropped'
} as const;

const STATUS = {
	FINISHED: 'finished',
	RELEASING: 'releasing',
	NOT_YET_RELEASED: 'announced',
	CANCELLED: 'cancelled',
	HIATUS: 'hiatus'
} as const;

const toDate = (d: FuzzyDate) =>
	d?.year
		? `${d.year}-${String(d.month ?? 1).padStart(2, '0')}-${String(d.day ?? 1).padStart(2, '0')}`
		: null;

const displayTitle = (m: AniMedia) => m.title.english ?? m.title.romaji ?? m.title.native ?? '?';

type AniStaff = {
	name: { full: string | null };
	image: { large: string | null } | null;
	description: string | null;
	dateOfBirth: FuzzyDate;
	staffMedia: { edges: { staffRole: string; node: AniMedia }[] };
	characterMedia: {
		edges: { characters: ({ name: { full: string | null } } | null)[]; node: AniMedia }[];
	};
};
const STAFF_FIELDS = `name { full } image { large } description(asHtml: false) dateOfBirth { year month day }
  staffMedia(sort: [START_DATE_DESC], perPage: 50) { edges { staffRole node { ${FIELDS} } } }
  characterMedia(sort: [START_DATE_DESC], perPage: 50) { edges { characters { name { full } } node { ${FIELDS} } } }`;

/** Someone's page (#159): their works as staff (roles shown on works) and as a voice actor. */
function toPerson(st: AniStaff): Person {
	const works: Person['works'] = [];
	const seen = new Set<string>();
	const add = (m: AniMedia, role: Person['works'][number]['role'], character: string | null) => {
		if (m.isAdult || seen.has(`${role}:${m.id}`)) return;
		seen.add(`${role}:${m.id}`);
		works.push({ ...toSearchResult(m), role, character });
	};
	for (const e of st.staffMedia.edges)
		for (const role of STAFF_ROLES[e.staffRole] ?? []) add(e.node, role, null);
	for (const e of st.characterMedia.edges)
		add(
			e.node,
			'voice',
			e.characters
				.map((c) => c?.name.full)
				.filter(Boolean)
				.join(', ') || null
		);
	const d = st.dateOfBirth;
	const pad = (n: number | null) => String(n).padStart(2, '0');
	return {
		name: st.name.full ?? '?',
		image: realPhoto(st.image?.large),
		bio: plainText(st.description),
		birthday: d?.year
			? d.month && d.day
				? `${d.year}-${pad(d.month)}-${pad(d.day)}`
				: String(d.year)
			: null,
		works: works.sort(newestFirst)
	};
}

/** AniList relation types kept on the media page (#173); the others (characters, summaries,
 * compilations, alternative versions) are left out. */
const RELATIONS: Record<string, RelationKind> = {
	SOURCE: 'source',
	ADAPTATION: 'adaptation',
	PREQUEL: 'prequel',
	SEQUEL: 'sequel',
	SPIN_OFF: 'spin_off',
	SIDE_STORY: 'side_story'
};

/**
 * AniList's ADAPTATION and SOURCE do not say which way they point (an anime lists its manga as
 * an ADAPTATION): the older of the two is the source; undated, a manga before an anime.
 */
export function relationOf(
	relationType: string,
	from: Pick<AniMedia, 'type' | 'startDate'>,
	to: Pick<AniMedia, 'type' | 'startDate'>
): RelationKind {
	const kind = RELATIONS[relationType];
	if (kind !== 'source' && kind !== 'adaptation') return kind;
	const a = toDate(from.startDate);
	const b = toDate(to.startDate);
	if (a && b && a !== b) return b < a ? 'source' : 'adaptation';
	if (from.type !== to.type) return to.type === 'MANGA' ? 'source' : 'adaptation';
	return kind;
}

/** Whether a came out after b, as far as both dates are known (year, then month, then day). */
function isAfter(a: FuzzyDate | undefined, b: FuzzyDate | undefined) {
	for (const part of ['year', 'month', 'day'] as const) {
		const [x, y] = [a?.[part], b?.[part]];
		if (!x || !y) return false;
		if (x !== y) return x > y;
	}
	return false;
}

/**
 * The series entries before or after this one, those that can be its previous or next season. A
 * prequel made after the series and less followed than it is a work of its own, not its first
 * season: One Piece (1999) has MONSTERS (2024), one episode, as its PREQUEL.
 */
function seasonsBeside(m: AniMedia, relation: 'PREQUEL' | 'SEQUEL'): Related[] {
	return (m.relations?.edges ?? [])
		.filter((e) => e.relationType === relation && SERIES_FORMATS.includes(e.node.format ?? ''))
		.map((e) => e.node)
		.filter((node) => {
			const [before, after] = relation === 'PREQUEL' ? [node, m] : [m, node];
			return !(
				isAfter(before.startDate, after.startDate) &&
				(before.popularity ?? 0) < (after.popularity ?? 0)
			);
		});
}

/**
 * Where a search result stands in its franchise (#179), from its relations when the query asked
 * for them: the main work of a special or spin-off, else the previous season of a series.
 */
function placeOf(m: AniMedia): Pick<SearchResult, 'seasonOf' | 'sideOf'> {
	const edges = m.relations?.edges ?? [];
	const parent = edges.find((e) => e.relationType === 'PARENT');
	if (parent) return { sideOf: String(parent.node.id) };
	const prequel = SERIES_FORMATS.includes(m.format ?? '')
		? seasonsBeside(m, 'PREQUEL')[0]
		: undefined;
	return prequel ? { seasonOf: String(prequel.id) } : {};
}

const toSearchResult = (m: AniMedia): SearchResult => ({
	...placeOf(m),
	provider: 'anilist',
	externalId: String(m.id),
	type: m.type === 'ANIME' ? 'anime' : 'manga',
	title: displayTitle(m),
	originalTitle: m.title.native,
	year: yearOf(toDate(m.startDate)),
	posterUrl: m.coverImage?.large ?? null,
	isAdult: m.isAdult,
	votes: m.popularity ?? undefined,
	releaseDate: m.startDate?.year
		? [m.startDate.year, m.startDate.month, m.startDate.month && m.startDate.day]
				.filter(Boolean)
				.map((n) => String(n).padStart(2, '0'))
				.join('-')
		: null
});

/** An AniList trailer (#184): YouTube or Dailymotion; null when none. */
function trailerOf(m: AniMedia): Trailer | null {
	const site = m.trailer?.site?.toLowerCase();
	return m.trailer?.id && (site === 'youtube' || site === 'dailymotion')
		? { site, key: m.trailer.id }
		: null;
}

/** AniList's streaming links (#183), French ones first, one per site. */
function streamingOf(m: AniMedia): WatchOption[] {
	const rank = (l: string | null) => (l === 'French' ? 0 : !l ? 1 : l === 'English' ? 2 : 3);
	const links = (m.externalLinks ?? [])
		.filter((l) => l.type === 'STREAMING' && l.url)
		.sort((a, b) => rank(a.language) - rank(b.language));
	const seen = new Set<string>();
	return links
		.filter((l) => !seen.has(l.site) && !!seen.add(l.site))
		.map((l) => ({ kind: 'stream' as const, name: l.site, logo: l.icon, url: l.url! }));
}

function toProviderMedia(m: AniMedia): ProviderMedia {
	const isAnime = m.type === 'ANIME';
	return {
		media: {
			type: isAnime ? 'anime' : 'manga',
			title: displayTitle(m),
			originalTitle: m.title.native,
			overview: plainText(m.description),
			status: m.status ? STATUS[m.status] : null,
			startDate: toDate(m.startDate),
			endDate: toDate(m.endDate),
			posterUrl: m.coverImage?.extraLarge ?? m.coverImage?.large ?? null,
			backdropUrl: m.bannerImage,
			runtimeMinutes: isAnime ? m.duration : null,
			totalUnits: isAnime ? m.episodes : m.chapters,
			totalUnitsSecondary: isAnime ? null : m.volumes,
			isAdult: m.isAdult,
			extra: {
				format: m.format,
				genres: m.genres ?? [],
				...(isAnime && { studios: m.studios?.nodes.map((s) => s.name) ?? [] }),
				...((m.staff || m.characters) && { credits: credits(m) }),
				...(isAnime && { trailer: trailerOf(m), streaming: streamingOf(m) }),
				ratings: providerRating(
					'anilist',
					m.averageScore ?? m.meanScore,
					100,
					m.popularity ?? null,
					m.siteUrl ?? `https://anilist.co/${isAnime ? 'anime' : 'manga'}/${m.id}`
				)
			}
		},
		externalIds: [
			{ provider: 'anilist', externalId: String(m.id) },
			...(m.idMal ? [{ provider: 'mal' as const, externalId: String(m.idMal) }] : [])
		],
		titles: uniqueTitles([
			{ title: m.title.english, locale: 'en' },
			{ title: m.title.romaji, locale: 'ja-Latn' },
			{ title: m.title.native, locale: 'ja' },
			...(m.synonyms ?? []).map((title) => ({ title, locale: null }))
		])
	};
}

/**
 * One work for a chain of AniList seasons (docs/franchises-anime.md): the first season's
 * details, the last one's end, every season's ids and titles.
 */
function toFranchise(chain: AniMedia[]): ProviderMedia {
	const [first, last] = [chain[0], chain.at(-1)!];
	const base = toProviderMedia(first);
	const parts = chain.map(toProviderMedia);
	const counts = chain.map((m) => m.episodes);
	return {
		media: {
			...base.media,
			endDate: toDate(last.endDate),
			// A season airing makes the franchise airing; otherwise the last season tells
			status: chain.some((m) => m.status === 'RELEASING')
				? 'releasing'
				: last.status
					? STATUS[last.status]
					: null,
			totalUnits: counts.every((c) => c !== null) ? counts.reduce((a, b) => a! + b!, 0) : null,
			totalUnitsSecondary: chain.length,
			isAdult: chain.some((m) => m.isAdult),
			extra: {
				...base.media.extra,
				// The latest season's trailer; every season's services, the latest season's link
				trailer: chain.map(trailerOf).findLast(Boolean) ?? null,
				streaming: Object.values(
					Object.fromEntries(chain.flatMap(streamingOf).map((o) => [o.name, o] as const))
				)
			}
		},
		externalIds: parts.flatMap((p) => p.externalIds),
		titles: uniqueTitles(
			parts.flatMap((p) => p.titles.map((t) => ({ title: t.title, locale: t.locale ?? null })))
		),
		seasons: chain.map((m, i): FranchiseSeason => ({
			number: i + 1,
			anilistId: String(m.id),
			title: displayTitle(m),
			airDate: toDate(m.startDate),
			status: m.status ? STATUS[m.status] : null,
			episodeCount: m.episodes,
			posterUrl: m.coverImage?.large ?? null
		}))
	};
}

export type AniListClient = ProviderClient & {
	/** Upcoming episodes of several anime, by AniList id (one request). */
	schedules(ids: string[]): Promise<Map<string, { episode: number; airingAt: number }[]>>;
	/** Public lists of an AniList user; null when the profile is private or unknown. */
	userList(userName: string, type: 'anime' | 'manga'): Promise<ImportItem[] | null>;
	/** AniList media for MyAnimeList ids (50 per request); ids AniList does not know are absent. */
	byMalIds(ids: number[], type: 'anime' | 'manga'): Promise<Map<number, ProviderMedia>>;
	/**
	 * An anime found by title and year (within one), then its TV sequels in order: AniList has one
	 * entry per season where TMDB/Trakt have one show. A film is alone. Null when not found.
	 */
	animeSeasons(title: string, year: number | null, movie: boolean): Promise<ProviderMedia[] | null>;
};

const SERIES_FORMATS = ['TV', 'TV_SHORT', 'ONA'];
// Every format but music videos (a null format_in makes AniList answer 500)
const ANY_FORMATS = [...SERIES_FORMATS, 'MOVIE', 'OVA', 'SPECIAL'];
const MAX_SEASONS = 30;

/** The most ids of one page, so of one request. */
const BATCH_MAX = 50;
const BATCH_MS = 100;

/**
 * Lookups by id share one request (a home page asks for dozens at once): those made within
 * `BATCH_MS`, and until the rate limiter lets the request start. AniList counts an `id_in` page as
 * one request, but every aliased field as one.
 */
function batched<T extends { id: number }>(
	limiter: RateLimiter,
	load: (ids: number[], limiter: RateLimiter) => Promise<T[]>
) {
	type Batch = { ids: Set<number>; rows: Promise<Map<number, T>> };
	let open: Batch | null = null;
	return async (id: string): Promise<T | null> => {
		const n = Number(id);
		if (!Number.isInteger(n)) return null;
		if (!open || open.ids.size >= BATCH_MAX) {
			const ids = new Set<number>();
			const batch: Batch = {
				ids,
				rows: new Promise((r) => setTimeout(r, BATCH_MS)).then(async () => {
					await limiter();
					if (open === batch) open = null;
					// This wait was the first attempt's; only retries wait again
					let waited = true;
					const retries = async () => {
						if (!waited) await limiter();
						waited = false;
					};
					return new Map((await load([...ids], retries)).map((row) => [row.id, row]));
				})
			};
			open = batch;
		}
		open.ids.add(n);
		return (await open.rows).get(n) ?? null;
	};
}

export function createAniListClient(
	opts: { fetch?: Fetch; limiter?: RateLimiter } = {}
): AniListClient {
	const fetch = opts.fetch ?? globalThis.fetch;
	// AniList allows 30 a minute: 25 and bursts of 5, so a page's few requests start together
	const limiter = opts.limiter ?? createRateLimiter(25, 5);
	const searches = new Map<
		string,
		Promise<Record<'anime' | 'manga', { media: AniMedia[] }> | null>
	>();

	async function query<T>(
		gql: string,
		variables: Record<string, unknown>,
		wait = limiter
	): Promise<T | null> {
		const res = await fetchJson<{
			data: T | null;
			errors?: { message: string; status?: number }[];
		}>('anilist', URL, {
			fetch,
			limiter: wait,
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ query: gql, variables })
		});
		// AniList answers 404 inside a 200/404 body with errors[].status
		if (!res || res.errors?.some((e) => e.status === 404)) return null;
		if (res.errors?.length) throw new ProviderError('anilist', 200, res.errors[0].message);
		return res.data;
	}

	const aniType = (type: MediaType) => {
		if (type === 'anime') return 'ANIME';
		if (type === 'manga') return 'MANGA';
		throw new Error(`AniList does not handle ${type}`);
	};

	// Anime and manga share one id space, so a batch mixes both
	type Parent = Pick<AniMedia, 'id' | 'type' | 'startDate'> & {
		relations: { edges: { relationType: string; node: AniMedia }[] };
	};
	const relationsById = batched(limiter, async (ids, wait) => {
		const data = await query<{ Page: { media: Parent[] } }>(
			`query ($ids: [Int]) {
				Page(perPage: ${BATCH_MAX}) { media(id_in: $ids) {
					id type startDate { year month day } relations { edges { relationType node { ${FIELDS} } } }
				} }
			}`,
			{ ids },
			wait
		);
		return data?.Page.media ?? [];
	});
	type Recommended = {
		id: number;
		recommendations: { nodes: { mediaRecommendation: AniMedia | null }[] };
	};
	const recommendationsById = batched(limiter, async (ids, wait) => {
		const data = await query<{ Page: { media: Recommended[] } }>(
			`query ($ids: [Int]) {
				Page(perPage: ${BATCH_MAX}) { media(id_in: $ids) {
					id recommendations(sort: RATING_DESC, perPage: 15) { nodes { mediaRecommendation { ${FIELDS} } } }
				} }
			}`,
			{ ids },
			wait
		);
		return data?.Page.media ?? [];
	});
	const staffById = batched(limiter, async (ids, wait) => {
		const data = await query<{ Page: { staff: (AniStaff & { id: number })[] } }>(
			`query ($ids: [Int]) {
				Page(perPage: ${BATCH_MAX}) { staff(id_in: $ids) { id ${STAFF_FIELDS} } }
			}`,
			{ ids },
			wait
		);
		return data?.Page.staff ?? [];
	});

	// The relations of every given entry (a franchise's seasons), the entries themselves left out
	// (a season's sequel is the next season of the same work)
	async function related(ids: string[], type: MediaType): Promise<RelatedResult[]> {
		aniType(type);
		const parents = await Promise.all(ids.map(relationsById));
		return parents.flatMap((m) =>
			(m?.relations.edges ?? [])
				.filter((e) => RELATIONS[e.relationType] && !ids.includes(String(e.node.id)))
				.map((e) => ({
					...toSearchResult(e.node),
					relation: relationOf(e.relationType, m!, e.node)
				}))
		);
	}
	return {
		types: ['anime', 'manga'],

		async search(q, type) {
			aniType(type);
			// The page searches anime and manga in two jobs: one request answers both, so the second
			// does not wait 2 s for the rate limiter
			let both = searches.get(q);
			if (!both) {
				both = query<Record<'anime' | 'manga', { media: AniMedia[] }>>(
					`query ($q: String) {
						anime: Page(perPage: 20) { media(search: $q, type: ANIME, sort: SEARCH_MATCH) { ${SEARCH_FIELDS} } }
						manga: Page(perPage: 20) { media(search: $q, type: MANGA, sort: SEARCH_MATCH) { ${SEARCH_FIELDS} } }
					}`,
					{ q }
				);
				searches.set(q, both);
				// shortcut: kept 10 s in memory, enough for the sibling job; the provider cache keeps the rest
				const forget = () => setTimeout(() => searches.delete(q), 10_000);
				both.then(forget, forget);
			}
			const data = await both;
			return (data?.[type as 'anime' | 'manga'].media ?? []).map(toSearchResult);
		},

		async trending(type) {
			const data = await query<{ Page: { media: AniMedia[] } }>(
				`query ($type: MediaType) {
					Page(perPage: 20) { media(type: $type, sort: TRENDING_DESC, isAdult: false) { ${SEARCH_FIELDS} } }
				}`,
				{ type: aniType(type) }
			);
			return (data?.Page.media ?? []).map(toSearchResult);
		},

		async recommendations(id, type) {
			aniType(type);
			return ((await recommendationsById(id))?.recommendations.nodes ?? [])
				.map((n) => n.mediaRecommendation)
				.filter((m): m is AniMedia => !!m)
				.map(toSearchResult);
		},

		// A franchise is one work: its later seasons are left out
		async classics(type) {
			const data = await query<{ Page: { media: AniMedia[] } }>(
				`query ($type: MediaType) {
					Page(perPage: 50) { media(type: $type, sort: POPULARITY_DESC, isAdult: false) { ${SEARCH_FIELDS} } }
				}`,
				{ type: aniType(type) }
			);
			return (data?.Page.media ?? []).map(toSearchResult).filter((r) => !r.seasonOf);
		},

		async upcoming(type) {
			const data = await query<{ Page: { media: AniMedia[] } }>(
				`query ($type: MediaType) {
					Page(perPage: 30) { media(type: $type, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) { ${FIELDS} } }
				}`,
				{ type: aniType(type) }
			);
			return (data?.Page.media ?? []).map(toSearchResult);
		},

		// Sequels, spin-offs and adaptations (a manga's anime): of any type, released or not
		async sequels(id, type) {
			return (await related([id], type)).filter((r) =>
				['sequel', 'spin_off', 'adaptation'].includes(r.relation)
			);
		},

		related,

		async person(id) {
			const staff = await staffById(id);
			return staff ? toPerson(staff) : null;
		},

		async get(id, type) {
			const fields = `${DETAIL_FIELDS} ${CREDIT_FIELDS} ${RELATED_FIELDS}`;
			const byId = new Map<number, AniMedia | null>();
			const load = async (id: number) => {
				if (!byId.has(id)) {
					const data = await query<{ Media: AniMedia | null }>(
						`query ($id: Int, $type: MediaType) { Media(id: $id, type: $type) { ${fields} } }`,
						{ id, type: aniType(type) }
					);
					byId.set(id, data?.Media ?? null);
				}
				return byId.get(id)!;
			};
			const m = await load(Number(id));
			if (!m) return null;
			const isSeries = (f: string | null | undefined) => SERIES_FORMATS.includes(f ?? '');
			if (type !== 'anime' || !isSeries(m.format)) return toProviderMedia(m);

			// Series seasons around it: back through prequels to the first, then sequels in order.
			// Several series sequels (rare): the earliest is the next season.
			const next = (s: AniMedia, relation: 'PREQUEL' | 'SEQUEL') =>
				seasonsBeside(s, relation)
					.map((n) => ({ id: n.id, date: toDate(n.startDate ?? null) ?? '9999' }))
					.sort((a, b) => a.date.localeCompare(b.date))[0]?.id;
			let root = m;
			for (const seen = new Set([m.id]); seen.size < MAX_SEASONS;) {
				const id = next(root, 'PREQUEL');
				const prequel = id && !seen.has(id) ? await load(id) : null;
				if (!prequel) break;
				seen.add(prequel.id);
				root = prequel;
			}
			const chain = [root];
			while (chain.length < MAX_SEASONS) {
				const id = next(chain.at(-1)!, 'SEQUEL');
				const sequel = id && !chain.some((s) => s.id === id) ? await load(id) : null;
				if (!sequel) break;
				chain.push(sequel);
			}
			// A side branch of the chain (a second sequel) stays a work of its own
			return chain.includes(m) ? toFranchise(chain) : toProviderMedia(m);
		},

		async schedules(ids) {
			const found = new Map<string, { episode: number; airingAt: number }[]>();
			if (!ids.length) return found;
			const data = await query<{
				Page: {
					media: {
						id: number;
						airingSchedule: { nodes: { episode: number; airingAt: number }[] };
					}[];
				};
			}>(
				`query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) {
					id airingSchedule(notYetAired: true, perPage: 50) { nodes { episode airingAt } }
				} } }`,
				{ ids: ids.map(Number) }
			);
			for (const m of data?.Page.media ?? []) found.set(String(m.id), m.airingSchedule.nodes);
			return found;
		},

		async byMalIds(ids, type) {
			const found = new Map<number, ProviderMedia>();
			for (let i = 0; i < ids.length; i += 50) {
				const data = await query<{ Page: { media: AniMedia[] } }>(
					`query ($ids: [Int], $type: MediaType) {
						Page(perPage: 50) { media(idMal_in: $ids, type: $type) { ${DETAIL_FIELDS} } }
					}`,
					{ ids: ids.slice(i, i + 50), type: aniType(type) }
				);
				for (const m of data?.Page.media ?? []) {
					if (m.idMal) found.set(m.idMal, toProviderMedia(m));
				}
			}
			return found;
		},

		async animeSeasons(title, year, movie) {
			const fields = `${DETAIL_FIELDS} ${RELATED_FIELDS}`;
			const find = async (q: string, formats: string[], keep?: (r: AniMedia) => boolean) => {
				const data = await query<{ Page: { media: AniMedia[] } }>(
					`query ($q: String, $formats: [MediaFormat]) {
						Page(perPage: 10) { media(search: $q, type: ANIME, format_in: $formats, sort: SEARCH_MATCH) { ${fields} } }
					}`,
					{ q, formats }
				);
				return data?.Page.media.find(
					(r) =>
						(keep?.(r) ?? true) &&
						(year === null || (r.startDate?.year != null && Math.abs(r.startDate.year - year) <= 1))
				);
			};
			// AniList's search misses some English titles: retry without accents ("Shippūden"),
			// without "the Movie", then the part before ":" or "!" ("Food Wars! Shokugeki no Soma"),
			// and last in any format (OVAs, a "film" AniList lists as TV). Only on failure.
			const plain = title.normalize('NFD').replace(/\p{M}/gu, '');
			const noMovie = plain.replace(/[\s:-]*\bthe movie\b/i, '').trim();
			const queries = [...new Set([title, plain, noMovie])];
			const prefix = noMovie.split(/[:!]/)[0].trim();
			const norm = (s: string) =>
				s
					.normalize('NFD')
					.replace(/\p{M}/gu, '')
					.toLowerCase()
					.replace(/[^\p{L}\p{N}]+/gu, ' ')
					.trim();
			// A franchise name ("Fate/Grand Order") finds other works: only an entry of that exact name
			const named = (r: AniMedia) =>
				[r.title.english, r.title.romaji, ...(r.synonyms ?? [])].some(
					(t) => !!t && norm(t) === norm(prefix)
				);
			let m: AniMedia | undefined;
			for (const formats of [movie ? ['MOVIE'] : SERIES_FORMATS, ANY_FORMATS]) {
				for (const q of queries) m ??= await find(q, formats);
				if (!m && prefix && !queries.includes(prefix)) m = await find(prefix, formats, named);
			}
			const seasons: ProviderMedia[] = [];
			while (m && seasons.length < MAX_SEASONS) {
				seasons.push(toProviderMedia(m));
				if (movie || !SERIES_FORMATS.includes(m.format ?? '')) break; // films, OVAs: one entry
				const next: Related | undefined = seasonsBeside(m, 'SEQUEL')[0];
				if (!next) break;
				const sequel = await query<{ Media: AniMedia | null }>(
					`query ($id: Int) { Media(id: $id, type: ANIME) { ${fields} } }`,
					{ id: next.id }
				);
				m = sequel?.Media ?? undefined;
			}
			return seasons.length ? seasons : null;
		},

		async userList(userName, type) {
			const items: ImportItem[] = [];
			for (let chunk = 1; ; chunk++) {
				const data = await query<{ MediaListCollection: ListCollection | null }>(
					`query ($user: String, $type: MediaType, $chunk: Int) {
						MediaListCollection(userName: $user, type: $type, chunk: $chunk, perChunk: 500) {
							hasNextChunk
							lists { isCustomList entries {
								status score(format: POINT_100) progress progressVolumes repeat notes
								startedAt { year month day } completedAt { year month day }
								media { ${DETAIL_FIELDS} }
							} }
						}
					}`,
					{ user: userName, type: aniType(type), chunk }
				);
				const collection = data?.MediaListCollection;
				if (!collection) return chunk === 1 ? null : items;
				// Custom lists repeat entries already in the status lists
				for (const list of collection.lists.filter((l) => !l.isCustomList)) {
					for (const e of list.entries) {
						items.push({
							label: displayTitle(e.media),
							type,
							media: toProviderMedia(e.media),
							entry: {
								status: LIST_STATUS[e.status],
								progress: e.progress ?? 0,
								progressSecondary: e.progressVolumes ?? 0,
								score: e.score ? Math.round(e.score) : null, // 0 means "not rated"
								startedOn: toDate(e.startedAt),
								completedOn: toDate(e.completedAt),
								repeatCount: e.repeat ?? 0,
								review: null,
								notes: e.notes || null
							}
						});
					}
				}
				if (!collection.hasNextChunk) return items;
			}
		},

		// AniList only knows air dates through its schedule: list the upcoming episodes.
		async episodes(id, type) {
			if (type !== 'anime') return null;
			const data = await query<{
				Media: {
					duration: number | null;
					airingSchedule: { nodes: { episode: number; airingAt: number }[] };
				} | null;
			}>(
				`query ($id: Int) { Media(id: $id, type: ANIME) {
					duration airingSchedule(notYetAired: true, perPage: 50) { nodes { episode airingAt } }
				} }`,
				{ id: Number(id) }
			);
			const m = data?.Media;
			if (!m) return null;
			return {
				upcomingOnly: true,
				seasons: [],
				episodes: m.airingSchedule.nodes.map((n) => ({
					seasonNumber: null,
					number: n.episode,
					absoluteNumber: n.episode,
					title: null,
					airDate: new Date(n.airingAt * 1000),
					runtimeMinutes: m.duration
				}))
			};
		}
	};
}
