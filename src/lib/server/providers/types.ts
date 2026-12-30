import type { media, mediaExternalIds, mediaTitles } from '../db/schema';
import type { BookSeries } from '../../book-titles';
import type { BookLookup } from '../imports/types';

export type MediaType = (typeof media.$inferInsert)['type'];
export type Provider = (typeof mediaExternalIds.$inferInsert)['provider'];

/** Lightweight row shown in search results, before the media is imported. */
export type SearchResult = {
	provider: Provider;
	externalId: string;
	type: MediaType;
	title: string;
	originalTitle: string | null;
	year: number | null;
	posterUrl: string | null;
	isAdult: boolean;
	/**
	 * How many users rated it (TMDB, Open Library) or have it in a list (AniList), when the provider
	 * says: tells homonyms apart, and well-known works from obscure ones in a search.
	 */
	votes?: number;
	/** TMDB, with `keepAnime`: Japanese animation, which AniList owns (imports look it up there). */
	anime?: boolean;
	/** "2027-03-12", "2027-03" or "2027", as precise as the provider knows (#166). */
	releaseDate?: string | null;
	/**
	 * AniList search (#179): the season before this one of a series (its PREQUEL series), so the
	 * search shows the franchise once; `sideOf`: the work a special or spin-off belongs to.
	 */
	seasonOf?: string;
	sideOf?: string;
	/** Books: who wrote it, its place in a series, and its other ids (`openlibrary:OL1W`, `isbn13:…`). */
	authors?: string[];
	series?: BookSeries | null;
	aliases?: string[];
};

/** How a work relates to another (#173), in the order the media page lists them. */
export const RELATION_KINDS = [
	'source',
	'adaptation',
	'prequel',
	'sequel',
	'collection',
	'spin_off',
	'side_story'
] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];
/** A related work; `position`: its number in a film saga (TMDB collection). */
export type RelatedResult = SearchResult & { relation: RelationKind; position?: number };

/** Crew roles shown on the media page (#156), translated there; provider jobs outside it are dropped. */
export const CREW_ROLES = [
	'director',
	'creator',
	'author',
	'story',
	'art',
	'writer',
	'music'
] as const;
export type CrewRole = (typeof CREW_ROLES)[number];

/**
 * Who made a work (#156), kept in `media.extra.credits`. Cast: the actor and their character
 * (TMDB), or the character and their Japanese voice actor (AniList). Images are hot-linked.
 */
export type Credits = {
	/** `CREDITS_VERSION` when people carry their provider `id` (#159); absent before. */
	v?: number;
	crew: { id?: string; name: string; image: string | null; roles: CrewRole[] }[];
	/**
	 * `id`: the person's page (#159), for AniList the voice actor's. `guest`: an episode's guest
	 * star (#160).
	 */
	cast: { id?: string; name: string; image: string | null; role: string | null; guest?: boolean }[];
	/** An episode's credits completed with its regular cast (#160, fetched on its page). */
	full?: boolean;
};
export const CAST_MAX = 15;
/** Bumped when stored credits miss something: the backfill and first visits fetch them again. */
export const CREDITS_VERSION = 2;

/** One crew row per person, their roles merged in the order met. */
export function mergeCrew(
	rows: { id?: string; name: string; image: string | null; role: CrewRole }[]
) {
	const out: Credits['crew'] = [];
	for (const { id, name, image, role } of rows) {
		const person = out.find((p) => (id ? p.id === id : p.name === name));
		if (!person) out.push({ ...(id && { id }), name, image, roles: [role] });
		else if (!person.roles.includes(role)) person.roles.push(role);
	}
	return out;
}

/**
 * What the provider's users think of a work (#165), kept in `media.extra.ratings` (an empty list
 * when none: not asked again). `score` out of 100 like every score in Vulu; `votes`: TMDB votes,
 * AniList members with it in a list, Open Library ratings.
 */
export type ProviderRating = {
	/** The type's provider (#165), or a source that only rates (#172, `extra.moreRatings`). */
	source: 'tmdb' | 'anilist' | 'openlibrary' | RatingSource;
	score: number;
	votes: number | null;
	url: string;
};
/** Sources that own no type, only rate works (#172): fetched after the import, from its ids. */
export const RATING_SOURCES = ['imdb', 'trakt', 'mal', 'google_books'] as const;
export type RatingSource = (typeof RATING_SOURCES)[number];
/** Fewer votes than this say nothing: left out. */
export const RATING_MIN_VOTES = 10;

/** A provider score on its own scale (0-10, 0-100, 0-5) as a rating out of 100; null when too thin. */
export function providerRating(
	source: ProviderRating['source'],
	raw: number | null | undefined,
	max: number,
	votes: number | null | undefined,
	url: string
): ProviderRating[] {
	if (raw === null || raw === undefined || !(raw > 0) || raw > max) return [];
	if (votes !== null && votes !== undefined && votes < RATING_MIN_VOTES) return [];
	return [{ source, score: Math.round((raw / max) * 1000) / 10, votes: votes ?? null, url }];
}

/**
 * One edition of a book (#168), from Open Library: a translation, a paperback, a publisher. Kept
 * on the reader's entry (`library_entries.edition`): its cover, title and page count are theirs.
 */
export type BookEdition = {
	/** Open Library edition id, e.g. OL26979318M, or the BnF record's, e.g. cb42440795q. */
	key: string;
	title: string;
	publisher: string | null;
	/** As Open Library gives it: "2017", "May 2022". */
	date: string | null;
	year: number | null;
	/** ISO 639-2 codes ("eng", "fre"). */
	languages: string[];
	pages: number | null;
	cover: string | null;
	isbn: string | null;
	format: string | null;
	/** Top-level entries of its table of contents, when it has one: a chapter count (#167). */
	chapters: number | null;
};

/** What someone did on a work, the person page's groups (#159). */
/** `self`: playing themselves (documentaries, premieres, talk shows), shown last (#181). */
export type PersonRole = CrewRole | 'cast' | 'voice' | 'self';
export const PERSON_ROLES: PersonRole[] = [
	'director',
	'creator',
	'author',
	'story',
	'art',
	'writer',
	'music',
	'cast',
	'voice',
	'self'
];
/** Someone's page (#159), built from the provider's answer: nothing is stored but the cache. */
export type Person = {
	name: string;
	image: string | null;
	bio: string | null;
	/** YYYY-MM-DD, or YYYY when the provider only knows the year. */
	birthday: string | null;
	/** Newest first; one row per work and role, `character` for cast and voice. */
	works: (SearchResult & { role: PersonRole; character: string | null })[];
};
/** Providers with person pages, and the shape of their ids. */
export const PERSON_IDS = {
	tmdb: /^\d{1,10}$/,
	anilist: /^\d{1,10}$/,
	openlibrary: /^OL\d{1,12}A$/
};
export type PersonProvider = keyof typeof PERSON_IDS;
/** Newest first, works without a year last. */
export const newestFirst = (a: { year: number | null }, b: { year: number | null }) =>
	(b.year ?? -1) - (a.year ?? -1);

export type SearchOptions = {
	year?: number;
	english?: boolean;
	keepAnime?: boolean;
	/** Books: Open Library's answer alone, shown while the slower BnF is still searching. */
	quick?: boolean;
};

/** Everything needed to insert or refresh a media in the catalogue. */
export type ProviderMedia = {
	media: Omit<typeof media.$inferInsert, 'id' | 'createdAt' | 'updatedAt'>;
	/** The first one is the primary id (source of truth for syncs). */
	externalIds: { provider: Provider; externalId: string }[];
	titles: Omit<typeof mediaTitles.$inferInsert, 'id' | 'mediaId'>[];
	/** Anime franchises: the AniList entries chained as seasons 1…N (docs/franchises-anime.md). */
	seasons?: FranchiseSeason[];
	/** Books found by ISBN (#168): the edition it names, for the imported entry. */
	edition?: BookEdition | null;
	/** Only the search index's view of a book (`lookup`): never overwrites a work already stored. */
	brief?: true;
};

export type FranchiseSeason = {
	number: number;
	anilistId: string;
	title: string | null;
	airDate: string | null;
	status: ProviderMedia['media']['status'];
	episodeCount: number | null;
	posterUrl: string | null;
};

/** Seasons and episodes of a TV show or anime, for episode tracking and the calendar. */
export type ProviderEpisodes = {
	seasons: {
		number: number; // 0 = specials
		title: string | null;
		airDate: string | null;
		episodeCount: number | null;
		posterUrl: string | null;
	}[];
	episodes: {
		seasonNumber: number | null; // null for anime (one AniList entry per season)
		number: number;
		absoluteNumber: number | null;
		title: string | null;
		airDate: Date | null;
		runtimeMinutes: number | null;
		overview?: string | null;
		stillUrl?: string | null; // TMDB only
		/** TMDB: the episode's directors, writers and guest stars (#160). */
		credits?: Credits | null;
	}[];
	/** TMDB: the show's synopsis in the client's language (AniList's are in English). */
	overview?: string | null;
	/** True when only upcoming episodes are listed (AniList airing schedule). */
	upcomingOnly: boolean;
};

/** A work's trailer (#184): a video id on its site, kept in `media.extra.trailer` (null: none). */
export type Trailer = { site: 'youtube' | 'dailymotion'; key: string };
/** One way to watch a work (#183): a service, how (subscription, free, rent, buy) and a link. */
export type WatchOption = {
	kind: 'stream' | 'free' | 'rent' | 'buy';
	name: string;
	logo: string | null;
	url: string;
};
/** Where to watch a work in a country (#183): JustWatch's data through TMDB, its watch page. */
export type WatchProviders = { link: string; options: WatchOption[] };

/** How a catalogue book is known: its Open Library works, an ISBN, its French title and author. */
export type BookIds = {
	workIds: string[];
	isbns: string[];
	title: string | null;
	author: string | null;
};

export type { Chapter, Toc } from '../../book-progress';

export interface ProviderClient {
	readonly types: readonly MediaType[];
	/**
	 * `year` narrows the search and `english` gives English titles, where the provider supports
	 * it (TMDB): imports from English-titled sources match on them. TMDB leaves anime out (AniList
	 * owns them) unless `keepAnime`, for imports that look them up on AniList.
	 */
	search(query: string, type: MediaType, opts?: SearchOptions): Promise<SearchResult[]>;
	/** Null when the provider does not know this id. */
	/** `quick`: someone is waiting, what one request or two tell is enough (books). */
	get(
		externalId: string,
		type: MediaType,
		opts?: { quick?: boolean }
	): Promise<ProviderMedia | null>;
	/** Only for types with episodes (tv, anime). Null when the provider does not know this id. */
	episodes?(externalId: string, type: MediaType): Promise<ProviderEpisodes | null>;
	/** What is popular this week. */
	trending?(type: MediaType): Promise<SearchResult[]>;
	/** The works most of the provider's users have seen, of any year (quick start). */
	classics?(type: MediaType): Promise<SearchResult[]>;
	/** Works the provider's users liked along with this one. */
	recommendations?(externalId: string, type: MediaType): Promise<SearchResult[]>;
	/** Works not released yet, most popular first (#166). */
	upcoming?(type: MediaType): Promise<SearchResult[]>;
	/** Works that follow this one (#166): a film's collection, AniList sequels and adaptations. */
	sequels?(externalId: string, type: MediaType): Promise<SearchResult[]>;
	/**
	 * Works related to this one (#173): a film's saga (itself included, numbered), AniList
	 * relations. `ids`: the work's ids at the provider (every season of an anime franchise).
	 */
	related?(ids: string[], type: MediaType): Promise<RelatedResult[]>;
	/** Someone's page (#159): who they are and their works. Null when the provider does not know them. */
	person?(id: string): Promise<Person | null>;
	/** TMDB: an episode's full credits, regulars included (#160). Null when unknown. */
	episodeCredits?(showId: string, season: number, episode: number): Promise<Credits | null>;
	/** TMDB (#183): where to watch a movie or show in `country`; null when nothing is known. */
	watch?(externalId: string, type: MediaType, country: string): Promise<WatchProviders | null>;
	/** Books (#168): the editions of a work, those with a cover and a page count first. */
	editions?(workId: string): Promise<BookEdition[] | null>;
	/** Books: the editions of a work under all its ids, French ones completed by the BnF. */
	bookEditions?(work: BookIds): Promise<BookEdition[]>;
	/** Books: the other volumes of a series, numbered. */
	volumes?(series: BookSeries, author: string): Promise<RelatedResult[]>;
	/** Shows (TMDB): the one with this TVDB id (TV Time imports); anime included. */
	findByTvdb?(id: string): Promise<SearchResult | null>;
	/** Books only: finds a book from an import row (ISBN first, then title and author). */
	lookup?(book: BookLookup): Promise<ProviderMedia | null>;
}

export const yearOf = (date: string | null | undefined) =>
	date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null;

/** Removes HTML tags and entities left in provider descriptions. */
export const plainText = (html: string | null | undefined) =>
	html
		? html
				.replace(/<br\s*\/?>/gi, '\n')
				.replace(/<[^>]+>/g, '')
				.replace(/&amp;/g, '&')
				.replace(/&quot;/g, '"')
				.replace(/&#039;/g, "'")
				.replace(/\n{3,}/g, '\n\n')
				.trim() || null
		: null;

/** Unique titles, the first occurrence winning (keeps the most specific locale). */
export function uniqueTitles(
	titles: { title: string | null | undefined; locale: string | null }[]
) {
	const seen = new Set<string>();
	const out: ProviderMedia['titles'] = [];
	for (const { title, locale } of titles) {
		const t = title?.trim();
		if (t && !seen.has(t)) {
			seen.add(t);
			out.push({ title: t, locale });
		}
	}
	return out;
}
