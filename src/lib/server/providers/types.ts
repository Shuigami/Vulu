import type { media, mediaExternalIds, mediaTitles } from '../db/schema';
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
	/** How many users rated it, when the provider says (TMDB): tells homonyms apart. */
	votes?: number;
	/** TMDB, with `keepAnime`: Japanese animation, which AniList owns (imports look it up there). */
	anime?: boolean;
};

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
	crew: { name: string; image: string | null; roles: CrewRole[] }[];
	cast: { name: string; image: string | null; role: string | null }[];
};
export const CAST_MAX = 15;

/** One crew row per person, their roles merged in the order met. */
export function mergeCrew(rows: { name: string; image: string | null; role: CrewRole }[]) {
	const out: Credits['crew'] = [];
	for (const { name, image, role } of rows) {
		const person = out.find((p) => p.name === name);
		if (!person) out.push({ name, image, roles: [role] });
		else if (!person.roles.includes(role)) person.roles.push(role);
	}
	return out;
}

export type SearchOptions = { year?: number; english?: boolean; keepAnime?: boolean };

/** Everything needed to insert or refresh a media in the catalogue. */
export type ProviderMedia = {
	media: Omit<typeof media.$inferInsert, 'id' | 'createdAt' | 'updatedAt'>;
	/** The first one is the primary id (source of truth for syncs). */
	externalIds: { provider: Provider; externalId: string }[];
	titles: Omit<typeof mediaTitles.$inferInsert, 'id' | 'mediaId'>[];
	/** Anime franchises: the AniList entries chained as seasons 1…N (docs/franchises-anime.md). */
	seasons?: FranchiseSeason[];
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
	}[];
	/** True when only upcoming episodes are listed (AniList airing schedule). */
	upcomingOnly: boolean;
};

export interface ProviderClient {
	readonly types: readonly MediaType[];
	/**
	 * `year` narrows the search and `english` gives English titles, where the provider supports
	 * it (TMDB): imports from English-titled sources match on them. TMDB leaves anime out (AniList
	 * owns them) unless `keepAnime`, for imports that look them up on AniList.
	 */
	search(query: string, type: MediaType, opts?: SearchOptions): Promise<SearchResult[]>;
	/** Null when the provider does not know this id. */
	get(externalId: string, type: MediaType): Promise<ProviderMedia | null>;
	/** Only for types with episodes (tv, anime). Null when the provider does not know this id. */
	episodes?(externalId: string, type: MediaType): Promise<ProviderEpisodes | null>;
	/** What is popular this week. */
	trending?(type: MediaType): Promise<SearchResult[]>;
	/** Works the provider's users liked along with this one. */
	recommendations?(externalId: string, type: MediaType): Promise<SearchResult[]>;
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
