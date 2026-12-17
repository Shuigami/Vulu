import { describe, expect, it } from 'vitest';
import type { RelatedResult } from './providers/types';
import { arrangeRelated } from './related';

const r = (id: string, relation: RelatedResult['relation'], over: Partial<RelatedResult> = {}) =>
	({
		provider: 'tmdb',
		externalId: id,
		type: 'movie',
		title: id,
		originalTitle: null,
		year: null,
		posterUrl: null,
		isAdult: false,
		relation,
		...over
	}) satisfies RelatedResult;

describe('related works (#173)', () => {
	it('orders by kind then saga number, each work once, without the work itself', () => {
		const arranged = arrangeRelated(
			[
				r('p3', 'collection', { position: 3 }),
				r('p1', 'collection', { position: 1 }),
				r('self', 'collection', { position: 2 }),
				r('book', 'source', { provider: 'openlibrary', type: 'book' }),
				r('book', 'source', { provider: 'openlibrary', type: 'book' }), // provider and Wikidata
				r('season', 'sequel'), // another season of the same franchise
				r('x', 'spin_off', { isAdult: true })
			],
			10,
			new Map([
				['tmdb:self', 10],
				['tmdb:season', 10],
				['tmdb:p1', 11]
			]),
			new Map([[11, { status: 'completed', score: 80 }]])
		);
		expect(arranged.map((a) => [a.externalId, a.mediaId, a.status, a.score])).toEqual([
			['book', null, null, null],
			['p1', 11, 'completed', 80],
			['p3', null, null, null]
		]);
	});
});
