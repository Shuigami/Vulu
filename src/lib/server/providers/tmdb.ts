// TMDB API v3 (movies, TV shows). Accepts either a v3 API key or a v4 read access token.
// https://developer.themoviedb.org/docs — stays well under the ~40 requests/second limit.
import { createRateLimiter, fetchJson, type Fetch, type RateLimiter } from './http';
import {
	CAST_MAX,
	CREDITS_VERSION,
	mergeCrew,
	providerRating,
	newestFirst,
	plainText,
	uniqueTitles,
	type Credits,
	type CrewRole,
	yearOf,
	type MediaType,
	type Person,
	type PersonRole,
	type ProviderClient,
	type ProviderEpisodes,
	type ProviderMedia,
	type RelatedResult,
	type SearchResult,
	type Trailer,
	type WatchOption
} from './types';

const BASE = 'https://api.themoviedb.org/3';
const LANGUAGE = 'fr-FR';
const image = (
	path: string | null | undefined,
	size: 'w92' | 'w185' | 'w342' | 'w780' | 'w1280'
) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);

type SearchItem = {
	id: number;
	title?: string; // movie
	name?: string; // tv
	original_title?: string;
	original_name?: string;
	release_date?: string;
	first_air_date?: string;
	poster_path: string | null;
	adult?: boolean;
	genre_ids?: number[];
	origin_country?: string[]; // tv
	original_language?: string;
	vote_count?: number;
};
type SeasonSummary = {
	season_number: number;
	name: string | null;
	air_date: string | null;
	episode_count: number | null;
	poster_path: string | null;
};
type SeasonDetail = {
	episodes?: {
		episode_number: number;
		name: string | null;
		air_date: string | null;
		runtime: number | null;
		overview?: string | null;
		still_path?: string | null;
		crew?: (TmdbPerson & { job: string })[];
		guest_stars?: CastMember[];
	}[];
};
type TmdbPerson = { id: number; name: string; profile_path: string | null };

type CastMember = TmdbPerson & {
	order?: number;
	character?: string; // movie
	roles?: { character: string; episode_count: number }[]; // tv, aggregate_credits
};
type Video = {
	site: string;
	key: string;
	type: string;
	official?: boolean;
	iso_639_1?: string | null;
	published_at?: string;
};
type Details = SearchItem & {
	vote_average?: number;
	videos?: { results?: Video[] };
	translations?: {
		translations?: {
			iso_639_1: string;
			iso_3166_1: string;
			data: { title?: string; name?: string; overview?: string };
		}[];
	};
	credits?: { cast?: CastMember[]; crew?: (TmdbPerson & { job: string })[] }; // movie
	aggregate_credits?: { cast?: CastMember[] }; // tv
	created_by?: TmdbPerson[]; // tv
	overview: string | null;
	status: string | null;
	backdrop_path: string | null;
	runtime?: number | null; // movie
	episode_run_time?: number[]; // tv
	last_air_date?: string | null;
	number_of_episodes?: number | null;
	number_of_seasons?: number | null;
	genres?: { id: number; name: string }[];
	original_language?: string;
	external_ids?: { imdb_id?: string | null; tvdb_id?: number | null };
	// movie: dates per country, `type` 1 premiere, 2 limited, 3 theatrical, 4 digital, 5 physical, 6 TV
	release_dates?: {
		results?: { iso_3166_1: string; release_dates: { type: number; release_date: string }[] }[];
	};
	alternative_titles?: {
		titles?: { title: string; iso_3166_1: string }[];
		results?: { title: string; iso_3166_1: string }[];
	};
};

const STATUS: Record<string, ProviderMedia['media']['status']> = {
	Released: 'finished',
	Ended: 'finished',
	'Returning Series': 'releasing',
	Canceled: 'cancelled',
	Rumored: 'announced',
	Planned: 'announced',
	'In Production': 'announced',
	'Post Production': 'announced',
	Pilot: 'announced'
};

/** The country whose release dates a movie follows (#178): the app's audience. */
const RELEASE_COUNTRY = 'FR';

/**
 * A movie's release in RELEASE_COUNTRY (#178): its first theatrical date, else its first digital
 * one, as YYYY-MM-DD; null when TMDB has none for the country.
 */
export function countryRelease(d: Pick<Details, 'release_dates'>, country = RELEASE_COUNTRY) {
	const dates =
		d.release_dates?.results?.find((r) => r.iso_3166_1 === country)?.release_dates ?? [];
	const first = (types: number[]) =>
		dates
			.filter((x) => types.includes(x.type) && x.release_date)
			.map((x) => x.release_date.slice(0, 10))
			.sort()[0] ?? null;
	return first([2, 3]) ?? first([4]);
}

/**
 * A movie's status from its release date (#178), not TMDB's, which says Released after any
 * premiere anywhere: announced before the date, finished from it. Cancelled and undated ones
 * keep TMDB's.
 */
export function movieStatus(
	tmdbStatus: string | null,
	release: string | null,
	today: string
): ProviderMedia['media']['status'] {
	if (tmdbStatus === 'Canceled') return 'cancelled';
	if (release) return release > today ? 'announced' : 'finished';
	return (tmdbStatus ? STATUS[tmdbStatus] : null) ?? null;
}

// Movie jobs kept, in the order shown; TV shows keep their creators only
const JOBS: Record<string, CrewRole> = {
	Director: 'director',
	Novel: 'author',
	Screenplay: 'writer',
	Writer: 'writer',
	'Original Music Composer': 'music'
};

// An episode's crew (#160): its directors and writers
const EPISODE_JOBS: Record<string, CrewRole> = {
	Director: 'director',
	Writer: 'writer',
	Teleplay: 'writer',
	Story: 'writer'
};
// A person's works (#159): the jobs shown on works, and TV creators
const PERSON_JOBS: Record<string, CrewRole> = { ...JOBS, ...EPISODE_JOBS, Creator: 'creator' };

const photo = (p: TmdbPerson) => image(p.profile_path, 'w185');
const crewRows = (
	crew: (TmdbPerson & { job: string })[] | undefined,
	jobs: Record<string, CrewRole>
) =>
	(crew ?? [])
		.filter((p) => p.job in jobs)
		.sort((a, b) => Object.keys(jobs).indexOf(a.job) - Object.keys(jobs).indexOf(b.job))
		.map((p) => ({ id: String(p.id), name: p.name, image: photo(p), role: jobs[p.job] }));
/**
 * "Self", "Himself (archive footage)", "Herself - Host", "Lui-même" (#181): someone playing
 * themselves, not a role.
 */
export const isSelf = (character: string | null | undefined) =>
	!!character &&
	/^\s*(self|himself|herself|themselves|lui-même|elle-même|eux-mêmes)\b/i.test(character);
/** TMDB's Talk, News and Reality genres: shows where people appear as themselves (#181). */
const APPEARANCE_GENRES = [10767, 10763, 10764];

const castRows = (cast: CastMember[] | undefined, guest = false) =>
	(cast ?? [])
		.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
		.slice(0, CAST_MAX)
		.map((p) => ({
			id: String(p.id),
			name: p.name,
			image: photo(p),
			// A making-of credits people as themselves: no role to show (#181)
			role: [p.character ?? p.roles?.[0]?.character].filter((c) => c && !isSelf(c))[0] || null,
			...(guest && { guest })
		}));

function credits(d: Details): Credits {
	const crew = d.created_by
		? d.created_by.map((p) => ({
				id: String(p.id),
				name: p.name,
				image: photo(p),
				role: 'creator' as const
			}))
		: crewRows(d.credits?.crew, JOBS);
	const cast = castRows(d.credits?.cast ?? d.aggregate_credits?.cast);
	return { v: CREDITS_VERSION, crew: mergeCrew(crew), cast };
}

/** An episode's credits (#160): its crew, then the regulars in it (full credits), then guests. */
const episodeCredits = (
	crew: (TmdbPerson & { job: string })[] | undefined,
	guests: CastMember[] | undefined,
	regulars?: CastMember[]
): Credits => ({
	v: CREDITS_VERSION,
	crew: mergeCrew(crewRows(crew, EPISODE_JOBS)),
	cast: [...castRows(regulars), ...castRows(guests, true)],
	...(regulars && { full: true })
});

type PersonCredit = SearchItem & {
	media_type: 'movie' | 'tv';
	character?: string;
	job?: string;
};
type PersonDetails = TmdbPerson & {
	biography?: string | null;
	birthday?: string | null;
	combined_credits?: { cast?: PersonCredit[]; crew?: PersonCredit[] };
};

/** Someone's page (#159): cast and kept crew jobs, anime and adult works left out. */
function toPerson(d: PersonDetails): Person {
	const works: Person['works'] = [];
	const seen = new Set<string>();
	const add = (c: PersonCredit, role: PersonRole, character: string | null) => {
		const key = `${role}:${c.media_type}:${c.id}`;
		if (seen.has(key) || c.adult || isAnime(c)) return;
		seen.add(key);
		works.push({ ...toResults([c], c.media_type)[0], role, character });
	};
	for (const c of d.combined_credits?.cast ?? [])
		if (isSelf(c.character) || c.genre_ids?.some((g) => APPEARANCE_GENRES.includes(g)))
			add(c, 'self', null);
		else add(c, 'cast', c.character || null);
	for (const c of d.combined_credits?.crew ?? [])
		if (c.job && c.job in PERSON_JOBS) add(c, PERSON_JOBS[c.job], null);
	return {
		name: d.name,
		image: image(d.profile_path, 'w342'),
		bio: d.biography || null,
		birthday: d.birthday || null,
		works: works.sort(newestFirst)
	};
}

const ANIMATION_GENRE = 16;
/**
 * Japanese animation, series and films: AniList is the source of truth for anime
 * (docs/v1-spec.md). Films have no origin country in results: their language tells.
 */
const isAnime = (r: SearchItem) =>
	(!!r.origin_country?.includes('JP') || r.original_language === 'ja') &&
	!!r.genre_ids?.includes(ANIMATION_GENRE);

/** Anime are left out, or kept and flagged for imports that look them up on AniList. */
const toResults = (items: SearchItem[] | undefined, type: MediaType, keepAnime = false) =>
	(items ?? [])
		.filter((r) => keepAnime || !isAnime(r))
		.map((r): SearchResult => ({
			provider: 'tmdb',
			externalId: String(r.id),
			type,
			title: r.title ?? r.name ?? '?',
			originalTitle: r.original_title ?? r.original_name ?? null,
			year: yearOf(r.release_date ?? r.first_air_date),
			posterUrl: image(r.poster_path, 'w342'),
			isAdult: r.adult ?? false,
			votes: r.vote_count,
			releaseDate: r.release_date || r.first_air_date || null,
			...(isAnime(r) && { anime: true })
		}));

/** JustWatch's offer kinds as shown (#183): subscription, free (with ads too), rent, buy. */
const WATCH_KINDS: [WatchOption['kind'], string[]][] = [
	['stream', ['flatrate']],
	['free', ['free', 'ads']],
	['rent', ['rent']],
	['buy', ['buy']]
];

/**
 * A work's English title and synopsis (#180), from TMDB's translations: the US one, else any
 * English; an English-language work's own title when the translation leaves it empty.
 */
export function englishOf(
	d: Pick<Details, 'translations' | 'original_language' | 'original_title' | 'original_name'>
) {
	const all = d.translations?.translations?.filter((t) => t.iso_639_1 === 'en') ?? [];
	const t = (all.find((x) => x.iso_3166_1 === 'US') ?? all[0])?.data;
	const own = d.original_language === 'en' ? (d.original_title ?? d.original_name) : undefined;
	const title = t?.title || t?.name || own || undefined;
	const overview = plainText(t?.overview) || undefined;
	return { ...(title && { title }), ...(overview && { overview }) };
}

/**
 * The trailer to show (#184): YouTube trailers before teasers, French before English before
 * none, official first, then the newest; null when there is none (asked: not fetched again).
 */
export function pickTrailer(videos: Video[] | undefined): Trailer | null {
	const lang = (v: Video) => (v.iso_639_1 === 'fr' ? 0 : v.iso_639_1 === 'en' ? 1 : 2);
	const best = (videos ?? [])
		.filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
		.sort(
			(a, b) =>
				Number(a.type !== 'Trailer') - Number(b.type !== 'Trailer') ||
				lang(a) - lang(b) ||
				Number(!a.official) - Number(!b.official) ||
				(b.published_at ?? '').localeCompare(a.published_at ?? '')
		)[0];
	return best ? { site: 'youtube', key: best.key } : null;
}

export function createTmdbClient(opts: {
	apiKey: string;
	fetch?: Fetch;
	limiter?: RateLimiter;
	/** TMDB's language: French by default (what imports store); English for English pages (#180). */
	language?: string;
}): ProviderClient {
	const fetch = opts.fetch ?? globalThis.fetch;
	const limiter = opts.limiter ?? createRateLimiter(600);
	// v4 read access tokens are JWTs; v3 keys go in the query string
	const isToken = opts.apiKey.startsWith('eyJ');

	function get<T>(path: string, params: Record<string, string>) {
		const query = new URLSearchParams({
			language: opts.language ?? LANGUAGE,
			...params,
			...(!isToken && { api_key: opts.apiKey })
		});
		return fetchJson<T>('tmdb', `${BASE}${path}?${query}`, {
			fetch,
			limiter,
			headers: isToken ? { Authorization: `Bearer ${opts.apiKey}` } : {}
		});
	}

	const kind = (type: MediaType) => {
		if (type === 'movie' || type === 'tv') return type;
		throw new Error(`TMDB client does not handle ${type}`);
	};

	// A film's saga, in release order, numbered (undated parts last)
	async function related([id]: string[], type: MediaType): Promise<RelatedResult[]> {
		if (kind(type) !== 'movie') return [];
		const d = await get<{ belongs_to_collection?: { id: number } | null }>(
			`/movie/${encodeURIComponent(id)}`,
			{}
		);
		const collection = d?.belongs_to_collection?.id;
		if (!collection) return [];
		const c = await get<{ parts?: SearchItem[] }>(`/collection/${collection}`, {});
		return toResults(c?.parts, type)
			.sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'))
			.map((r, i) => ({ ...r, relation: 'collection' as const, position: i + 1 }));
	}
	return {
		types: ['movie', 'tv'],

		async search(q, type, { year, english, keepAnime } = {}) {
			const res = await get<{ results: SearchItem[] }>(`/search/${kind(type)}`, {
				query: q,
				include_adult: 'false',
				// Movies: any release that year (festival or theatrical); shows: first air date
				...(year && { [type === 'movie' ? 'year' : 'first_air_date_year']: String(year) }),
				...(english && { language: 'en-US' })
			});
			return toResults(res?.results, type, keepAnime);
		},

		async findByTvdb(id) {
			const res = await get<{ tv_results?: SearchItem[] }>(`/find/${encodeURIComponent(id)}`, {
				external_source: 'tvdb_id'
			});
			return toResults(res?.tv_results, 'tv', true)[0] ?? null;
		},

		async trending(type) {
			const res = await get<{ results: SearchItem[] }>(`/trending/${kind(type)}/week`, {});
			return toResults(res?.results, type);
		},

		async recommendations(id, type) {
			const k = kind(type);
			const res = await get<{ results: SearchItem[] }>(
				`/${k}/${encodeURIComponent(id)}/recommendations`,
				{}
			);
			return toResults(res?.results, type);
		},

		async classics(type) {
			const page = (n: number) =>
				get<{ results: SearchItem[] }>(`/discover/${kind(type)}`, {
					include_adult: 'false',
					sort_by: 'vote_count.desc',
					page: String(n)
				});
			const pages = await Promise.all([page(1), page(2)]);
			return toResults(
				pages.flatMap((p) => p?.results ?? []),
				type
			);
		},

		async upcoming(type) {
			const k = kind(type);
			const today = new Date().toISOString().slice(0, 10);
			const res = await get<{ results: SearchItem[] }>(`/discover/${k}`, {
				include_adult: 'false',
				sort_by: 'popularity.desc',
				[k === 'movie' ? 'primary_release_date.gte' : 'first_air_date.gte']: today
			});
			return toResults(res?.results, type);
		},

		// New seasons of a show are the same work: only films have sequels of their own
		async sequels(id, type) {
			return (await related([id], type)).filter((r) => r.externalId !== id);
		},

		related,

		async get(id, type) {
			const k = kind(type);
			const d = await get<Details>(`/${k}/${encodeURIComponent(id)}`, {
				append_to_response: `external_ids,alternative_titles,videos,translations,${k === 'movie' ? 'credits,release_dates' : 'aggregate_credits'}`,
				// Trailers in French, else English or without language (#184)
				include_video_language: 'fr,en,null'
			});
			if (!d) return null;
			const isMovie = k === 'movie';
			const title = d.title ?? d.name ?? '?';
			const original = d.original_title ?? d.original_name ?? null;
			const alternatives = d.alternative_titles?.titles ?? d.alternative_titles?.results ?? [];
			const imdb = d.external_ids?.imdb_id;
			const tvdb = d.external_ids?.tvdb_id;
			// Movies follow their French release (#178); the primary one stays in `extra`
			const release = isMovie ? (countryRelease(d) ?? d.release_date ?? null) : null;
			const en = englishOf(d);

			return {
				media: {
					type: k,
					title,
					originalTitle: original !== title ? original : null,
					overview: plainText(d.overview),
					status: isMovie
						? movieStatus(d.status, release || null, new Date().toISOString().slice(0, 10))
						: ((d.status ? STATUS[d.status] : null) ?? null),
					startDate: (isMovie ? release : d.first_air_date) || null,
					endDate: isMovie ? null : d.status === 'Ended' ? (d.last_air_date ?? null) : null,
					posterUrl: image(d.poster_path, 'w780'),
					backdropUrl: image(d.backdrop_path, 'w1280'),
					runtimeMinutes: isMovie ? (d.runtime ?? null) : (d.episode_run_time?.[0] ?? null),
					totalUnits: isMovie ? null : (d.number_of_episodes ?? null),
					totalUnitsSecondary: isMovie ? null : (d.number_of_seasons ?? null),
					isAdult: d.adult ?? false,
					extra: {
						genres: d.genres?.map((g) => g.name) ?? [],
						originalLanguage: d.original_language ?? null,
						// The English title and synopsis (#180): the page's language picks them
						i18n: en.title || en.overview ? { en } : {},
						...(isMovie && d.release_date && d.release_date !== release
							? { primaryRelease: d.release_date }
							: {}),
						credits: credits(d),
						trailer: pickTrailer(d.videos?.results),
						ratings: providerRating(
							'tmdb',
							d.vote_average,
							10,
							d.vote_count ?? 0,
							`https://www.themoviedb.org/${k}/${d.id}`
						)
					}
				},
				externalIds: [
					{ provider: 'tmdb', externalId: String(d.id) },
					...(imdb ? [{ provider: 'imdb' as const, externalId: imdb }] : []),
					...(tvdb ? [{ provider: 'tvdb' as const, externalId: String(tvdb) }] : [])
				],
				titles: uniqueTitles([
					{ title, locale: null }, // French when TMDB has a translation, original otherwise
					{ title: original, locale: d.original_language ?? null },
					...(en.title ? [{ title: en.title, locale: 'en' }] : []),
					...alternatives
						.filter((a) => ['FR', 'US', 'GB', 'JP'].includes(a.iso_3166_1))
						.map((a) => ({ title: a.title, locale: null }))
				])
			};
		},

		async watch(id, type, country) {
			const k = kind(type);
			type Offer = { provider_name: string; logo_path?: string | null; display_priority?: number };
			const d = await get<{
				results?: Record<string, { link: string } & Partial<Record<string, Offer[]>>>;
			}>(`/${k}/${encodeURIComponent(id)}/watch/providers`, {});
			const here = d?.results?.[country];
			if (!here) return null;
			const options: WatchOption[] = WATCH_KINDS.flatMap(([kind, keys]) =>
				keys
					.flatMap((key) => here[key] ?? [])
					.sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
					.map((o) => ({
						kind,
						name: o.provider_name,
						logo: image(o.logo_path, 'w92'),
						url: here.link
					}))
			);
			// One row per service and kind ("Netflix" and "Netflix Standard with Ads")
			const seen = new Set<string>();
			const unique = options.filter((o) => {
				const key = `${o.kind}:${o.name.replace(/ (Standard )?with Ads$/, '')}`;
				return !seen.has(key) && !!seen.add(key);
			});
			return unique.length ? { link: here.link, options: unique } : null;
		},

		async person(id) {
			const d = await get<PersonDetails>(`/person/${encodeURIComponent(id)}`, {
				append_to_response: 'combined_credits'
			});
			return d && toPerson(d);
		},

		async episodeCredits(showId, season, episode) {
			const d = await get<{
				cast?: CastMember[];
				guest_stars?: CastMember[];
				crew?: (TmdbPerson & { job: string })[];
			}>(`/tv/${encodeURIComponent(showId)}/season/${season}/episode/${episode}/credits`, {});
			return d && episodeCredits(d.crew, d.guest_stars, d.cast ?? []);
		},

		async episodes(id, type) {
			if (type !== 'tv') return null;
			const show = await get<{ seasons?: SeasonSummary[]; overview?: string }>(
				`/tv/${encodeURIComponent(id)}`,
				{}
			);
			if (!show) return null;
			const summaries = (show.seasons ?? []).sort((a, b) => a.season_number - b.season_number);

			// TMDB appends up to 20 sub-requests to one call: fetch seasons 20 at a time
			const details: Record<string, SeasonDetail | undefined> = {};
			for (let i = 0; i < summaries.length; i += 20) {
				const chunk = summaries.slice(i, i + 20).map((s) => `season/${s.season_number}`);
				Object.assign(
					details,
					await get(`/tv/${encodeURIComponent(id)}`, { append_to_response: chunk.join(',') })
				);
			}

			let absolute = 0;
			const episodes: ProviderEpisodes['episodes'] = [];
			for (const s of summaries) {
				for (const e of details[`season/${s.season_number}`]?.episodes ?? []) {
					episodes.push({
						seasonNumber: s.season_number,
						number: e.episode_number,
						// Specials (season 0) stay out of the absolute numbering
						absoluteNumber: s.season_number > 0 ? ++absolute : null,
						title: e.name || null,
						airDate: e.air_date ? new Date(`${e.air_date}T00:00:00Z`) : null,
						runtimeMinutes: e.runtime ?? null,
						overview: e.overview || null,
						stillUrl: image(e.still_path, 'w780'),
						// Nothing to show: no credits stored, the strip stays away
						credits:
							e.crew?.length || e.guest_stars?.length ? episodeCredits(e.crew, e.guest_stars) : null
					});
				}
			}
			return {
				upcomingOnly: false,
				overview: plainText(show.overview),
				seasons: summaries.map((s) => ({
					number: s.season_number,
					title: s.name || null,
					airDate: s.air_date || null,
					episodeCount: s.episode_count ?? null,
					posterUrl: image(s.poster_path, 'w342')
				})),
				episodes
			};
		}
	};
}
