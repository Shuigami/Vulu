// Genres in the page's language. Works keep the names their provider gave (TMDB in French with a
// few in English, AniList in English); this fixed table gives each one a key and both names.
import type { Locale } from './i18n';

const GENRES: Record<string, Record<Locale, string>> = {
	action: { en: 'Action', fr: 'Action' },
	adventure: { en: 'Adventure', fr: 'Aventure' },
	animation: { en: 'Animation', fr: 'Animation' },
	comedy: { en: 'Comedy', fr: 'Comédie' },
	crime: { en: 'Crime', fr: 'Crime' },
	documentary: { en: 'Documentary', fr: 'Documentaire' },
	drama: { en: 'Drama', fr: 'Drame' },
	ecchi: { en: 'Ecchi', fr: 'Ecchi' },
	family: { en: 'Family', fr: 'Familial' },
	fantasy: { en: 'Fantasy', fr: 'Fantastique' },
	hentai: { en: 'Hentai', fr: 'Hentai' },
	history: { en: 'History', fr: 'Histoire' },
	horror: { en: 'Horror', fr: 'Horreur' },
	kids: { en: 'Kids', fr: 'Jeunesse' },
	'magical-girl': { en: 'Mahou Shoujo', fr: 'Magical girl' },
	mecha: { en: 'Mecha', fr: 'Mecha' },
	music: { en: 'Music', fr: 'Musique' },
	mystery: { en: 'Mystery', fr: 'Mystère' },
	news: { en: 'News', fr: 'Actualités' },
	politics: { en: 'Politics', fr: 'Politique' },
	psychological: { en: 'Psychological', fr: 'Psychologique' },
	reality: { en: 'Reality', fr: 'Téléréalité' },
	romance: { en: 'Romance', fr: 'Romance' },
	'science-fiction': { en: 'Science fiction', fr: 'Science-fiction' },
	'slice-of-life': { en: 'Slice of Life', fr: 'Tranche de vie' },
	soap: { en: 'Soap', fr: 'Feuilleton' },
	sports: { en: 'Sports', fr: 'Sport' },
	supernatural: { en: 'Supernatural', fr: 'Surnaturel' },
	talk: { en: 'Talk', fr: 'Talk-show' },
	thriller: { en: 'Thriller', fr: 'Thriller' },
	'tv-movie': { en: 'TV Movie', fr: 'Téléfilm' },
	war: { en: 'War', fr: 'Guerre' },
	western: { en: 'Western', fr: 'Western' }
};

/** Provider names that are not one of the names above; TMDB's shows have double genres. */
const OTHER_NAMES: Record<string, string[]> = {
	'Science-Fiction': ['science-fiction'],
	'Science Fiction': ['science-fiction'],
	'Sci-Fi': ['science-fiction'],
	'Action & Adventure': ['action', 'adventure'],
	'Science-Fiction & Fantastique': ['science-fiction', 'fantasy'],
	'Sci-Fi & Fantasy': ['science-fiction', 'fantasy'],
	'War & Politics': ['war', 'politics']
};

/** Every known provider name, with the keys it stands for (also read by SQL, library.ts). */
export const GENRE_KEYS: Record<string, string[]> = {
	...Object.fromEntries(
		Object.entries(GENRES).flatMap(([key, names]) => [
			[names.en, [key]],
			[names.fr, [key]]
		])
	),
	...OTHER_NAMES
};

/** A provider's genre as keys; an unknown one is its own key, a key stays itself. */
export const genreKeys = (name: string): string[] =>
	Object.hasOwn(GENRE_KEYS, name) ? GENRE_KEYS[name] : [name];

export const genreName = (key: string, locale: Locale) =>
	Object.hasOwn(GENRES, key) ? GENRES[key][locale] : key;

/** A work's genres as the page shows them, each once. */
export const genreNames = (names: string[], locale: Locale) => [
	...new Set(names.flatMap(genreKeys).map((k) => genreName(k, locale)))
];

/** The provider names a key covers, to find the works that carry one. */
export const namesOfGenre = (key: string) => [
	key,
	...Object.keys(GENRE_KEYS).filter((name) => GENRE_KEYS[name].includes(key))
];
