import type { MediaType } from './labels';

/** Local results that make providers unnecessary. */
export const LOCAL_ENOUGH = 5;

/**
 * Which providers the search box asks while someone types, and how long after the last key: TMDB
 * answers fast; AniList allows 30 requests a minute and Open Library is slow, so they wait until
 * typing has stopped. Manga only when picked: a second AniList request for each search.
 */
export function remoteWaves(
	type: MediaType | null,
	local: number
): { types: MediaType[]; after: number }[] {
	if (local >= LOCAL_ENOUGH) return [];
	if (type) return [{ types: [type], after: type === 'movie' || type === 'tv' ? 300 : 700 }];
	return [
		{ types: ['movie', 'tv'], after: 300 },
		{ types: ['anime', 'book'], after: 900 }
	];
}
