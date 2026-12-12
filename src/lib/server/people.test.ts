import { describe, expect, it } from 'vitest';
import { groupWorks, personKey } from './people';
import type { Person } from './providers/types';

const work = (externalId: string, role: Person['works'][number]['role'], over = {}) => ({
	provider: 'tmdb' as const,
	externalId,
	type: 'movie' as const,
	title: externalId,
	originalTitle: null,
	year: 2020,
	posterUrl: null,
	isAdult: false,
	role,
	character: null,
	...over
});

describe('person pages (#159)', () => {
	it('checks the provider and the id from the URL', () => {
		expect(personKey('tmdb', '525')).toBe('tmdb');
		expect(personKey('openlibrary', 'OL79034A')).toBe('openlibrary');
		expect(personKey('openlibrary', 'OL1W')).toBeNull();
		expect(personKey('imdb', '525')).toBeNull();
		expect(personKey('tmdb', '../x')).toBeNull();
	});

	it("groups works by role and marks the viewer's entries", () => {
		const groups = groupWorks(
			[
				work('1', 'cast', { character: 'Paul' }),
				work('2', 'director'),
				work('3', 'director', { isAdult: true }),
				// Two seasons of one franchise: one work
				work('4', 'director'),
				work('5', 'director')
			],
			new Map([
				['tmdb:2', 20],
				['tmdb:4', 40],
				['tmdb:5', 40]
			]),
			new Map([[20, { status: 'completed', score: 80 }]])
		);
		expect(groups.map((g) => g.role)).toEqual(['director', 'cast']);
		expect(groups[0].works.map((w) => [w.externalId, w.mediaId, w.status, w.score])).toEqual([
			['2', 20, 'completed', 80],
			['4', 40, null, null]
		]);
		expect(groups[1].works[0]).toMatchObject({ mediaId: null, character: 'Paul', status: null });
	});
});
