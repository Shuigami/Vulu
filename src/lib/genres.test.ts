import { describe, expect, it } from 'vitest';
import { genreKeys, genreName, genreNames } from './genres';

describe('genres of every provider, in one language', () => {
	it('reads the same genre from TMDB in French, in English and from AniList', () => {
		expect(genreKeys('Aventure')).toEqual(['adventure']);
		expect(genreKeys('Adventure')).toEqual(['adventure']);
		expect(genreName('adventure', 'fr')).toBe('Aventure');
		expect(genreName('adventure', 'en')).toBe('Adventure');
	});

	it('splits TMDB’s double genres, and names each once', () => {
		expect(genreNames(['Action & Adventure', 'Action', 'Drame'], 'fr')).toEqual([
			'Action',
			'Aventure',
			'Drame'
		]);
	});

	it('keeps a genre it does not know', () => {
		expect(genreNames(['Steampunk'], 'fr')).toEqual(['Steampunk']);
		expect(genreKeys('constructor')).toEqual(['constructor']);
	});
});
