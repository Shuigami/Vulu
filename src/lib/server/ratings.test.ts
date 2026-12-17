import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { media, mediaExternalIds } from './db/schema';
import type { Fetch } from './providers/http';
import {
	createRatingSources,
	importImdbRatings,
	shownRatings,
	updateRatings,
	type MoreRatings
} from './ratings';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
function fakeFetch(routes: [string, () => Response][]) {
	const calls: string[] = [];
	const fetch: Fetch = async (input) => {
		const url = String(input);
		calls.push(url);
		const route = routes.find(([part]) => url.includes(part));
		return route ? route[1]() : new Response('not found', { status: 404 });
	};
	return { fetch, calls };
}
const work = (over: object) => ({
	type: 'movie' as const,
	title: 'Dune',
	authors: [],
	ids: {},
	...over
});

describe('rating sources (#172)', () => {
	it('skips the sources without their key, and works they cannot rate', () => {
		const sources = createRatingSources({});
		expect(Object.keys(sources)).toEqual(['google_books']);
		expect(sources.google_books!(work({}))).toBeNull();
	});

	it('Trakt by IMDb id, MyAnimeList by MAL id, Google Books by exact title and author', async () => {
		const { fetch, calls } = fakeFetch([
			['api.trakt.tv', () => json({ rating: 8.4, votes: 1234 })],
			['myanimelist', () => json({ mean: 9.1, num_scoring_users: 500 })],
			[
				'googleapis',
				() =>
					json({
						items: [
							{ volumeInfo: { title: 'Dune Messiah', averageRating: 5, ratingsCount: 900 } },
							{ volumeInfo: { title: 'Dune', averageRating: 4, ratingsCount: 12, infoLink: 'g1' } },
							{
								volumeInfo: { title: 'dune', averageRating: 4.5, ratingsCount: 80, infoLink: 'g2' }
							}
						]
					})
			]
		]);
		const s = createRatingSources({ TRAKT_CLIENT_ID: 't', MAL_CLIENT_ID: 'm' }, fetch);
		expect(await s.trakt!(work({ ids: { imdb: 'tt1160419' } }))).toEqual([
			{ source: 'trakt', score: 84, votes: 1234, url: 'https://trakt.tv/search/imdb/tt1160419' }
		]);
		expect(s.trakt!(work({ type: 'anime', ids: { imdb: 'tt1' } }))).toBeNull();
		expect(await s.mal!(work({ type: 'manga', ids: { mal: '2' } }))).toMatchObject([
			{ source: 'mal', score: 91, url: 'https://myanimelist.net/manga/2' }
		]);
		expect(await s.google_books!(work({ type: 'book', authors: ['Frank Herbert'] }))).toMatchObject(
			[{ source: 'google_books', score: 90, votes: 80, url: 'g2' }]
		);
		expect(calls[0]).toBe('https://api.trakt.tv/movies/tt1160419/ratings');
	});

	it('shows the most familiar ratings for the type first, three at most', () => {
		const r = (source: string, score = 50) => ({ source, score, votes: 100, url: '' });
		const extra = {
			ratings: [r('tmdb')],
			moreRatings: { imdb: r('imdb'), trakt: r('trakt'), google_books: null }
		};
		expect(shownRatings('movie', extra).map((x) => x.source)).toEqual(['imdb', 'tmdb', 'trakt']);
		expect(
			shownRatings('anime', { ratings: [r('anilist')], moreRatings: { mal: r('mal') } }).map(
				(x) => x.source
			)
		).toEqual(['mal', 'anilist']);
		expect(shownRatings('book', {})).toEqual([]);
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('stored ratings (#172)', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created: number[] = [];
	afterAll(async () => {
		await db.delete(media).where(inArray(media.id, created));
		await db.$client.end();
	});
	const more = async (id: number) => {
		const [row] = await db.select({ extra: media.extra }).from(media).where(eq(media.id, id));
		return row.extra as { moreRatings?: MoreRatings; moreRatingsAt?: string };
	};

	it('reads the IMDb dataset for the catalogue ids, keeping the other sources', async () => {
		const [film, unrated] = await db
			.insert(media)
			.values(['Rated', 'Unrated'].map((t) => ({ type: 'movie' as const, title: `${t} ${run}` })))
			.returning({ id: media.id });
		created.push(film.id, unrated.id);
		const tt = `tt9${run.replace(/\D/g, '').padEnd(8, '1').slice(0, 8)}`;
		await db.insert(mediaExternalIds).values([
			{ mediaId: film.id, provider: 'imdb', externalId: tt },
			{ mediaId: unrated.id, provider: 'imdb', externalId: `${tt}0` }
		]);

		// Trakt first, then the dataset: both kept
		const { fetch: traktFetch } = fakeFetch([['trakt', () => json({ rating: 7, votes: 50 })]]);
		const asked = await updateRatings(
			db,
			createRatingSources({ TRAKT_CLIENT_ID: 't' }, traktFetch),
			film.id
		);
		expect(asked).toEqual(['trakt']);

		const tsv = `tconst\taverageRating\tnumVotes\ntt0000001\t5.6\t2000\n${tt}\t8.1\t12345\n`;
		const { fetch } = fakeFetch([['imdbws', () => new Response(gzipSync(tsv))]]);
		expect(await importImdbRatings(db, fetch)).toBeGreaterThanOrEqual(1);
		const extra = await more(film.id);
		expect(extra.moreRatings).toEqual({
			trakt: { source: 'trakt', score: 70, votes: 50, url: `https://trakt.tv/search/imdb/${tt}` },
			imdb: { source: 'imdb', score: 81, votes: 12345, url: `https://www.imdb.com/title/${tt}/` }
		});
		expect(extra.moreRatingsAt).toBeTruthy();
		// Not in the dataset: nothing written (the dataset is the whole of IMDb's ratings)
		expect(await more(unrated.id)).toEqual({});
	});
});
