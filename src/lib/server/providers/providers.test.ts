import { describe, expect, it } from 'vitest';
import { createAniListClient } from './anilist';
import { createRateLimiter, fetchJson, ProviderError, type Fetch } from './http';
import { createOpenLibraryClient } from './openlibrary';
import { createTmdbClient, englishOf, isSelf, pickTrailer } from './tmdb';
import { createWikidataClient } from './wikidata';
import { providerRating, RATING_MIN_VOTES, type Credits } from './types';

const noWait = async () => {};
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), { status, headers });

/** Fake fetch answering from a list of [url substring, response] pairs, recording calls. */
function fakeFetch(routes: [string, () => Response][]) {
	const calls: { url: string; init?: RequestInit }[] = [];
	const fetch: Fetch = async (input, init) => {
		const url = String(input);
		calls.push({ url, init });
		const route = routes.find(([part]) => url.includes(part));
		if (!route) throw new Error(`Unexpected request ${url}`);
		return route[1]();
	};
	return { fetch, calls };
}

describe('http', () => {
	it('lets a burst through at once, then spaces requests', async () => {
		const wait = createRateLimiter(1200, 3); // one every 50 ms
		const start = Date.now();
		await Promise.all([wait(), wait(), wait()]);
		expect(Date.now() - start).toBeLessThan(40);
		await Promise.all([wait(), wait()]);
		expect(Date.now() - start).toBeGreaterThanOrEqual(95);
	});

	it('spaces requests according to the rate limit', async () => {
		const wait = createRateLimiter(1200); // one every 50 ms
		const start = Date.now();
		await Promise.all([wait(), wait(), wait()]);
		expect(Date.now() - start).toBeGreaterThanOrEqual(95);
	});

	it('asks again beside a request left hanging, the first answer wins', async () => {
		let calls = 0;
		const aborted: number[] = [];
		const fetch: Fetch = (_, init) => {
			const n = ++calls;
			init!.signal!.addEventListener('abort', () => aborted.push(n));
			return n === 1 ? new Promise(() => {}) : Promise.resolve(json({ n }));
		};
		const opts = { fetch, limiter: noWait, hedgeMs: 20 };
		expect(await fetchJson('test', 'https://x/hangs', opts)).toEqual({ n: 2 });
		expect(aborted).toEqual([1]);
		// Answered in time: asked once
		expect(await fetchJson('test', 'https://x/fine', opts)).toEqual({ n: 3 });
		expect(calls).toBe(3);
	});

	it('retries after a 429 and returns null on 404', async () => {
		let attempts = 0;
		const { fetch } = fakeFetch([
			[
				'/limited',
				() => (++attempts === 1 ? json({}, 429, { 'Retry-After': '0.01' }) : json({ ok: 1 }))
			],
			['/missing', () => json({}, 404)],
			['/broken', () => json({}, 400)]
		]);
		const opts = { fetch, limiter: noWait };
		expect(await fetchJson('test', 'https://x/limited', opts)).toEqual({ ok: 1 });
		expect(attempts).toBe(2);
		expect(await fetchJson('test', 'https://x/missing', opts)).toBeNull();
		await expect(fetchJson('test', 'https://x/broken?api_key=secret', opts)).rejects.toThrow(
			new ProviderError('test', 400, 'HTTP 400 for https://x/broken?api_key=***')
		);
	});
});

describe('AniList client', () => {
	const frieren = {
		id: 154587,
		idMal: 52991,
		type: 'ANIME',
		format: 'TV',
		status: 'FINISHED',
		title: {
			romaji: 'Sousou no Frieren',
			english: 'Frieren: Beyond Journey’s End',
			native: '葬送のフリーレン'
		},
		synonyms: ['Sōsō no Furīren', 'Sousou no Frieren'],
		description: 'An elf mage<br><br>after the <i>journey</i>.',
		startDate: { year: 2023, month: 9, day: 29 },
		endDate: { year: 2024, month: 3, day: 22 },
		episodes: 28,
		duration: 24,
		chapters: null,
		volumes: null,
		coverImage: { extraLarge: 'https://img/xl.jpg', large: 'https://img/l.jpg' },
		bannerImage: null,
		genres: ['Adventure', 'Fantasy'],
		isAdult: false,
		studios: { nodes: [{ name: 'Madhouse' }] }
	};

	it('answers an anime and a manga search with one request', async () => {
		const manga = { ...frieren, id: 118586, type: 'MANGA', format: 'MANGA' };
		const { fetch, calls } = fakeFetch([
			['anilist', () => json({ data: { anime: { media: [frieren] }, manga: { media: [manga] } } })]
		]);
		const client = createAniListClient({ fetch, limiter: noWait });
		const [anime, mangas] = await Promise.all([
			client.search('frieren', 'anime'),
			client.search('frieren', 'manga')
		]);
		expect(calls).toHaveLength(1);
		expect(anime.map((r) => [r.externalId, r.type])).toEqual([['154587', 'anime']]);
		expect(mangas.map((r) => [r.externalId, r.type])).toEqual([['118586', 'manga']]);
	});

	it('maps a media to the catalogue shape', async () => {
		const { fetch, calls } = fakeFetch([['anilist', () => json({ data: { Media: frieren } })]]);
		const client = createAniListClient({ fetch, limiter: noWait });
		const result = await client.get('154587', 'anime');

		expect(JSON.parse(String(calls[0].init?.body)).variables).toEqual({
			id: 154587,
			type: 'ANIME'
		});
		expect(result?.media).toMatchObject({
			type: 'anime',
			title: 'Frieren: Beyond Journey’s End',
			originalTitle: '葬送のフリーレン',
			overview: 'An elf mage\n\nafter the journey.',
			status: 'finished',
			startDate: '2023-09-29',
			totalUnits: 28,
			runtimeMinutes: 24,
			posterUrl: 'https://img/xl.jpg',
			extra: { format: 'TV', genres: ['Adventure', 'Fantasy'], studios: ['Madhouse'] }
		});
		expect(result?.externalIds).toEqual([
			{ provider: 'anilist', externalId: '154587' },
			{ provider: 'mal', externalId: '52991' }
		]);
		// Duplicates removed, accented romaji kept for the fuzzy search
		expect(result?.titles.map((t) => t.title)).toEqual([
			'Frieren: Beyond Journey’s End',
			'Sousou no Frieren',
			'葬送のフリーレン',
			'Sōsō no Furīren'
		]);
	});

	it('keeps the key staff roles and the characters with their voice actor (#156)', async () => {
		const ids: Record<string, number> = {};
		const person = (full: string | null) => ({
			id: (ids[String(full)] ??= Object.keys(ids).length + 1),
			name: { full },
			image: { medium: `https://img/${full}` }
		});
		const Media = {
			...frieren,
			staff: {
				edges: [
					{ role: 'Original Creator', node: person('Kanehito Yamada') },
					{ role: 'Director', node: person('Keiichirou Saitou') },
					{ role: 'Director (ep 3)', node: person('Someone Else') },
					{ role: 'Music', node: person('Evan Call') },
					{ role: 'Story & Art', node: person('Tsukasa Abe') },
					{ role: 'Original Creator', node: person('Tsukasa Abe') }
				]
			},
			characters: {
				edges: [
					{ node: person('Frieren'), voiceActors: [person('Atsumi Tanezaki')] },
					{
						node: {
							id: 99,
							name: { full: 'Himmel' },
							image: { medium: 'https://x/medium/default.jpg' }
						},
						voiceActors: []
					},
					{ node: person(null), voiceActors: [] }
				]
			}
		};
		const { fetch } = fakeFetch([['anilist', () => json({ data: { Media } })]]);
		const result = await createAniListClient({ fetch, limiter: noWait }).get('154587', 'anime');

		// People carry their AniList id (#159); a character opens their voice actor's page
		const id = (name: string) => String(ids[name]);
		expect(result?.media.extra?.credits).toEqual({
			v: 2,
			crew: [
				{
					id: id('Kanehito Yamada'),
					name: 'Kanehito Yamada',
					image: 'https://img/Kanehito Yamada',
					roles: ['creator']
				},
				{
					id: id('Keiichirou Saitou'),
					name: 'Keiichirou Saitou',
					image: 'https://img/Keiichirou Saitou',
					roles: ['director']
				},
				{
					id: id('Evan Call'),
					name: 'Evan Call',
					image: 'https://img/Evan Call',
					roles: ['music']
				},
				{
					id: id('Tsukasa Abe'),
					name: 'Tsukasa Abe',
					image: 'https://img/Tsukasa Abe',
					roles: ['story', 'art', 'creator']
				}
			],
			cast: [
				{
					id: id('Atsumi Tanezaki'),
					name: 'Frieren',
					image: 'https://img/Frieren',
					role: 'Atsumi Tanezaki'
				},
				{ name: 'Himmel', image: null, role: null }
			]
		});
	});

	it('returns null for an unknown id', async () => {
		const { fetch } = fakeFetch([
			[
				'anilist',
				() => json({ data: { Media: null }, errors: [{ message: 'Not Found.', status: 404 }] }, 404)
			]
		]);
		expect(await createAniListClient({ fetch, limiter: noWait }).get('1', 'anime')).toBeNull();
	});

	it('chains series seasons into one franchise, films and side branches left out', async () => {
		const edge = (relationType: string, id: number, format: string, year: number) => ({
			relationType,
			node: { id, format, startDate: { year, month: 1, day: 1 } }
		});
		const season = (
			id: number,
			format: string,
			year: number,
			episodes: number | null,
			edges: unknown[]
		) => ({
			...frieren,
			id,
			idMal: id + 100,
			format,
			status: episodes === null ? 'RELEASING' : 'FINISHED',
			title: { romaji: `Romaji ${id}`, english: `Show ${id}`, native: null },
			synonyms: [],
			startDate: { year, month: 1, day: 1 },
			endDate: { year, month: 3, day: 1 },
			episodes,
			relations: { edges }
		});
		const byId: Record<number, unknown> = {
			1: season(1, 'TV', 2020, 12, [edge('SEQUEL', 2, 'TV', 2021)]),
			2: season(2, 'TV', 2021, 13, [
				edge('PREQUEL', 1, 'TV', 2020),
				edge('SEQUEL', 3, 'MOVIE', 2022),
				edge('SEQUEL', 5, 'ONA', 2024), // the later of two series sequels: a side branch
				edge('SEQUEL', 4, 'TV', 2023)
			]),
			4: season(4, 'TV', 2023, null, [edge('PREQUEL', 2, 'TV', 2021)]),
			5: season(5, 'ONA', 2024, 6, [edge('PREQUEL', 2, 'TV', 2021)])
		};
		const asked: number[] = [];
		const fetch: Fetch = async (_url, init) => {
			const { id } = JSON.parse(String(init?.body)).variables;
			asked.push(id);
			return json({ data: { Media: byId[id] } });
		};
		const client = createAniListClient({ fetch, limiter: noWait });

		const result = (await client.get('2', 'anime'))!;
		expect(asked).toEqual([2, 1, 4]);
		expect(result.media).toMatchObject({
			title: 'Show 1',
			startDate: '2020-01-01',
			endDate: '2023-03-01',
			status: 'releasing',
			totalUnits: null, // the last season's count is not known yet
			totalUnitsSecondary: 3
		});
		expect(result.externalIds.map((e) => `${e.provider}:${e.externalId}`)).toEqual([
			'anilist:1',
			'mal:101',
			'anilist:2',
			'mal:102',
			'anilist:4',
			'mal:104'
		]);
		expect(result.titles.map((t) => t.title)).toContain('Show 4');
		expect(result.seasons).toEqual([
			{
				number: 1,
				anilistId: '1',
				title: 'Show 1',
				airDate: '2020-01-01',
				status: 'finished',
				episodeCount: 12,
				posterUrl: 'https://img/l.jpg'
			},
			{
				number: 2,
				anilistId: '2',
				title: 'Show 2',
				airDate: '2021-01-01',
				status: 'finished',
				episodeCount: 13,
				posterUrl: 'https://img/l.jpg'
			},
			{
				number: 3,
				anilistId: '4',
				title: 'Show 4',
				airDate: '2023-01-01',
				status: 'releasing',
				episodeCount: null,
				posterUrl: 'https://img/l.jpg'
			}
		]);

		// The side branch stays a work of its own
		const side = (await client.get('5', 'anime'))!;
		expect(side.seasons).toBeUndefined();
		expect(side.media.title).toBe('Show 5');
	});

	it('a prequel released after a series is not its first season', async () => {
		// One Piece (1999) has MONSTERS (2024) as its PREQUEL
		const day = (year: number, month: number | null = null) => ({ year, month, day: null });
		const season = (
			id: number,
			startDate: unknown,
			popularity: number,
			relationType?: string,
			to?: number,
			toDate?: unknown,
			toPopularity?: number
		) => ({
			...frieren,
			id,
			idMal: id + 100,
			format: 'TV',
			title: { romaji: null, english: `Show ${id}`, native: null },
			synonyms: [],
			startDate,
			popularity,
			relations: {
				edges: relationType
					? [
							{
								relationType,
								node: { id: to, format: 'ONA', startDate: toDate, popularity: toPopularity }
							}
						]
					: []
			}
		});
		const byId: Record<number, unknown> = {
			1: season(1, day(2024, 1), 27, 'SEQUEL', 2, day(1999, 10), 781),
			2: season(2, day(1999, 10), 781, 'PREQUEL', 1, day(2024, 1), 27),
			// Announced for the year of its first season, without a month yet
			3: season(3, day(2027), 9, 'PREQUEL', 4, day(2027, 4), 5),
			4: season(4, day(2027, 4), 5, 'SEQUEL', 3, day(2027), 9),
			// The later prequel is the one people follow: Owarimonogatari, then Tsukimonogatari
			5: season(5, day(2015, 10), 133, 'SEQUEL', 6, day(2014, 12), 124),
			6: season(6, day(2014, 12), 124, 'PREQUEL', 5, day(2015, 10), 133)
		};
		const fetch: Fetch = async (_url, init) =>
			json({ data: { Media: byId[JSON.parse(String(init?.body)).variables.id] } });
		const client = createAniListClient({ fetch, limiter: noWait });
		const chain = async (id: string) =>
			(await client.get(id, 'anime'))!.seasons!.map((s) => s.anilistId);

		expect(await chain('2')).toEqual(['2']);
		expect((await client.get('2', 'anime'))!.media.title).toBe('Show 2');
		expect(await chain('1')).toEqual(['1']);
		expect(await chain('3')).toEqual(['4', '3']);
		expect(await chain('6')).toEqual(['5', '6']);
	});
});

describe('Open Library client', () => {
	it('follows work redirects and reads authors from the search index', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/works/OL893415W.json',
				() =>
					json({
						key: '/works/OL893415W',
						type: { key: '/type/redirect' },
						location: '/works/OL893414W'
					})
			],
			[
				'/works/OL893414W.json',
				() =>
					json({
						key: '/works/OL893414W',
						type: { key: '/type/work' },
						title: 'Dune',
						description: { type: '/type/text', value: 'Arrakis.' },
						// -1: a deleted cover; 999 has no image (#185)
						covers: [-1, 999, 11481354],
						subjects: ['Science fiction']
					})
			],
			['/b/id/999-', () => new Response(null, { status: 404 })],
			['/b/id/11481354-', () => new Response(null, { status: 302 })],
			[
				'/search.json',
				() =>
					json({
						docs: [
							{
								key: '/works/OL893414W',
								title: 'Dune',
								author_name: ['Frank Herbert'],
								author_key: ['OL79034A'],
								first_publish_year: 1965,
								number_of_pages_median: 608
							}
						]
					})
			]
		]);
		const result = await createOpenLibraryClient({ fetch, limiter: noWait }).get('OL893415W');

		expect(calls.some((c) => c.url.includes('q=key%3A%2Fworks%2FOL893414W'))).toBe(true);
		expect(calls.filter((c) => c.init?.method === 'HEAD')).toHaveLength(2);
		expect((calls[0].init?.headers as Record<string, string>)['User-Agent']).toContain(
			'github.com/Shuigami/Vulu'
		);
		expect(result?.externalIds).toEqual([{ provider: 'openlibrary', externalId: 'OL893414W' }]);
		expect(result?.media).toMatchObject({
			type: 'book',
			title: 'Dune',
			overview: 'Arrakis.',
			startDate: '1965-01-01',
			totalUnits: 608,
			posterUrl: 'https://covers.openlibrary.org/b/id/11481354-L.jpg?default=false',
			extra: {
				authors: ['Frank Herbert'],
				credits: {
					crew: [
						{
							name: 'Frank Herbert',
							image: 'https://covers.openlibrary.org/a/olid/OL79034A-M.jpg?default=false',
							roles: ['author']
						}
					],
					cast: []
				}
			}
		});
	});
});

describe('TMDB client', () => {
	const severance = {
		id: 95396,
		name: 'Severance',
		original_name: 'Severance',
		first_air_date: '2022-02-17',
		last_air_date: '2025-03-20',
		status: 'Returning Series',
		overview: 'Mark dirige une équipe.',
		poster_path: '/poster.jpg',
		backdrop_path: null,
		episode_run_time: [],
		number_of_episodes: 19,
		number_of_seasons: 2,
		genres: [{ id: 18, name: 'Drame' }],
		original_language: 'en',
		external_ids: { imdb_id: 'tt11280740', tvdb_id: 371980 },
		alternative_titles: { results: [{ title: 'Dissociés', iso_3166_1: 'FR' }] }
	};

	it('sends a v3 key as api_key and maps a TV show', async () => {
		const { fetch, calls } = fakeFetch([['/tv/95396', () => json(severance)]]);
		const result = await createTmdbClient({ apiKey: 'v3key', fetch, limiter: noWait }).get(
			'95396',
			'tv'
		);

		const url = new URL(calls[0].url);
		expect(url.searchParams.get('api_key')).toBe('v3key');
		expect(url.searchParams.get('language')).toBe('fr-FR');
		expect(result?.media).toMatchObject({
			type: 'tv',
			title: 'Severance',
			originalTitle: null,
			status: 'releasing',
			startDate: '2022-02-17',
			endDate: null,
			totalUnits: 19,
			totalUnitsSecondary: 2,
			posterUrl: 'https://image.tmdb.org/t/p/w780/poster.jpg'
		});
		expect(result?.externalIds.map((i) => i.provider)).toEqual(['tmdb', 'imdb', 'tvdb']);
		expect(result?.titles.map((t) => t.title)).toEqual(['Severance', 'Dissociés']);
	});

	it("reads a movie's director, writers and cast in the same request (#156)", async () => {
		const movie = {
			id: 438631,
			title: 'Dune',
			release_date: '2021-09-15',
			poster_path: null,
			backdrop_path: null,
			credits: {
				cast: [
					{ id: 2, name: 'Rebecca Ferguson', profile_path: null, order: 1, character: 'Jessica' },
					{ id: 1, name: 'Timothée Chalamet', profile_path: '/t.jpg', order: 0, character: 'Paul' }
				],
				crew: [
					{ id: 3, name: 'Denis Villeneuve', profile_path: '/d.jpg', job: 'Screenplay' },
					{ id: 4, name: 'Hans Zimmer', profile_path: null, job: 'Original Music Composer' },
					{ id: 3, name: 'Denis Villeneuve', profile_path: '/d.jpg', job: 'Director' },
					{ id: 5, name: 'Someone', profile_path: null, job: 'Gaffer' }
				]
			}
		};
		const { fetch, calls } = fakeFetch([['/movie/438631', () => json(movie)]]);
		const result = await createTmdbClient({ apiKey: 'v3key', fetch, limiter: noWait }).get(
			'438631',
			'movie'
		);

		expect(new URL(calls[0].url).searchParams.get('append_to_response')).toContain('credits');
		expect(result?.media.extra?.credits).toEqual({
			v: 2,
			crew: [
				{
					id: '3',
					name: 'Denis Villeneuve',
					image: 'https://image.tmdb.org/t/p/w185/d.jpg',
					roles: ['director', 'writer']
				},
				{ id: '4', name: 'Hans Zimmer', image: null, roles: ['music'] }
			],
			cast: [
				{
					id: '1',
					name: 'Timothée Chalamet',
					image: 'https://image.tmdb.org/t/p/w185/t.jpg',
					role: 'Paul'
				},
				{ id: '2', name: 'Rebecca Ferguson', image: null, role: 'Jessica' }
			]
		});
	});

	it('leaves Japanese animated series to AniList', async () => {
		const { fetch } = fakeFetch([
			[
				'/search/tv',
				() =>
					json({
						results: [
							{
								id: 1,
								name: 'Frieren',
								poster_path: null,
								genre_ids: [16, 10759],
								origin_country: ['JP']
							},
							{ id: 2, name: 'Arcane', poster_path: null, genre_ids: [16], origin_country: ['US'] }
						]
					})
			]
		]);
		const results = await createTmdbClient({ apiKey: 'k', fetch, limiter: noWait }).search(
			'x',
			'tv'
		);
		expect(results.map((r) => r.title)).toEqual(['Arcane']);
	});

	it('sends a v4 token as a bearer header', async () => {
		const { fetch, calls } = fakeFetch([['/search/movie', () => json({ results: [] })]]);
		await createTmdbClient({ apiKey: 'eyJtoken', fetch, limiter: noWait }).search('dune', 'movie');
		expect(calls[0].url).not.toContain('api_key');
		expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe(
			'Bearer eyJtoken'
		);
	});
});

describe('episodes', () => {
	it('reads TMDB seasons in one appended request, with absolute numbers outside specials', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'append_to_response=season',
				() =>
					json({
						'season/0': {
							episodes: [
								{ episode_number: 1, name: 'Spécial', air_date: '2021-12-15', runtime: 10 }
							]
						},
						'season/1': {
							episodes: [
								{
									episode_number: 1,
									name: 'Bonjour',
									air_date: '2022-02-17',
									runtime: 57,
									overview: 'Le début.',
									still_path: '/e1.jpg',
									// That episode's people (#160)
									crew: [
										{ id: 7, name: 'Kim', profile_path: null, job: 'Director' },
										{ id: 8, name: 'Lee', profile_path: null, job: 'Teleplay' },
										{ id: 9, name: 'Grip', profile_path: null, job: 'Key Grip' }
									],
									guest_stars: [
										{ id: 10, name: 'Guest', profile_path: null, character: 'Rival', order: 0 }
									]
								},
								{ episode_number: 2, name: '', air_date: null, runtime: null }
							]
						}
					})
			],
			[
				'/tv/95396',
				() =>
					json({
						seasons: [
							{
								season_number: 1,
								name: 'Saison 1',
								air_date: '2022-02-17',
								episode_count: 2,
								poster_path: '/s1.jpg'
							},
							{
								season_number: 0,
								name: 'Épisodes spéciaux',
								air_date: null,
								episode_count: 1,
								poster_path: null
							}
						]
					})
			]
		]);
		const result = await createTmdbClient({ apiKey: 'k', fetch, limiter: noWait }).episodes!(
			'95396',
			'tv'
		);

		expect(new URL(calls[1].url).searchParams.get('append_to_response')).toBe('season/0,season/1');
		expect(result?.seasons.map((s) => s.number)).toEqual([0, 1]);
		expect(result?.episodes).toEqual([
			{
				seasonNumber: 0,
				number: 1,
				absoluteNumber: null,
				title: 'Spécial',
				airDate: new Date('2021-12-15T00:00:00Z'),
				runtimeMinutes: 10,
				overview: null,
				stillUrl: null,
				credits: null
			},
			{
				seasonNumber: 1,
				number: 1,
				absoluteNumber: 1,
				title: 'Bonjour',
				airDate: new Date('2022-02-17T00:00:00Z'),
				runtimeMinutes: 57,
				overview: 'Le début.',
				stillUrl: 'https://image.tmdb.org/t/p/w780/e1.jpg',
				credits: {
					v: 2,
					crew: [
						{ id: '7', name: 'Kim', image: null, roles: ['director'] },
						{ id: '8', name: 'Lee', image: null, roles: ['writer'] }
					],
					cast: [{ id: '10', name: 'Guest', image: null, role: 'Rival', guest: true }]
				}
			},
			{
				seasonNumber: 1,
				number: 2,
				absoluteNumber: 2,
				title: null,
				airDate: null,
				runtimeMinutes: null,
				overview: null,
				stillUrl: null,
				credits: null
			}
		]);
		expect(result?.upcomingOnly).toBe(false);
	});

	it('reads the AniList airing schedule as upcoming episodes', async () => {
		const { fetch } = fakeFetch([
			[
				'anilist',
				() =>
					json({
						data: {
							Media: {
								duration: 24,
								airingSchedule: { nodes: [{ episode: 1181, airingAt: 1798985760 }] }
							}
						}
					})
			]
		]);
		const result = await createAniListClient({ fetch, limiter: noWait }).episodes!('21', 'anime');
		expect(result).toEqual({
			upcomingOnly: true,
			seasons: [],
			episodes: [
				{
					seasonNumber: null,
					number: 1181,
					absoluteNumber: 1181,
					title: null,
					airDate: new Date(1798985760 * 1000),
					runtimeMinutes: 24
				}
			]
		});
	});
});

describe('classics: what most people have seen (quick start)', () => {
	it('TMDB: the most voted works, two pages, without Japanese animation', async () => {
		const page = (n: number) => () =>
			json({
				results: [
					{ id: n, title: `Film ${n}`, release_date: '2010-07-21', vote_count: 9 },
					{ id: n + 10, title: 'Chihiro', original_language: 'ja', genre_ids: [16] }
				]
			});
		const { fetch, calls } = fakeFetch([
			['page=1', page(1)],
			['page=2', page(2)]
		]);
		const tmdb = createTmdbClient({ apiKey: 'k', fetch, limiter: noWait });
		expect((await tmdb.classics!('movie')).map((r) => r.title)).toEqual(['Film 1', 'Film 2']);
		expect(calls[0].url).toContain('sort_by=vote_count.desc');
	});

	it('AniList: the most followed works, later seasons left out', async () => {
		const work = (id: number, prequel?: number) => ({
			id,
			type: 'ANIME',
			format: 'TV',
			title: { romaji: `Anime ${id}`, english: null, native: null },
			startDate: { year: 2010 + id, month: 1, day: 1 },
			isAdult: false,
			popularity: 100,
			relations: {
				edges: prequel
					? [
							{
								relationType: 'PREQUEL',
								node: { id: prequel, format: 'TV', popularity: 200, startDate: { year: 2010 } }
							}
						]
					: []
			}
		});
		const { fetch } = fakeFetch([
			['anilist', () => json({ data: { Page: { media: [work(1), work(2, 1), work(3)] } } })]
		]);
		const client = createAniListClient({ fetch, limiter: noWait });
		expect((await client.classics!('anime')).map((r) => r.externalId)).toEqual(['1', '3']);
	});
});

describe('trending and recommendations', () => {
	it('TMDB: trending and recommendations without Japanese animation', async () => {
		const items = [
			{ id: 1, name: 'Severance', first_air_date: '2022-02-18', poster_path: '/s.jpg' },
			{ id: 2, name: 'Frieren', origin_country: ['JP'], genre_ids: [16], poster_path: null },
			// Films carry no origin country: their language tells
			{ id: 3, title: 'Totoro', original_language: 'ja', genre_ids: [16], poster_path: null }
		];
		const { fetch, calls } = fakeFetch([['api.themoviedb.org', () => json({ results: items })]]);
		const tmdb = createTmdbClient({ apiKey: 'k', fetch, limiter: noWait });
		const trending = await tmdb.trending!('tv');
		expect(trending).toEqual([
			{
				provider: 'tmdb',
				externalId: '1',
				type: 'tv',
				title: 'Severance',
				originalTitle: null,
				year: 2022,
				posterUrl: 'https://image.tmdb.org/t/p/w342/s.jpg',
				isAdult: false,
				releaseDate: '2022-02-18'
			}
		]);
		expect(await tmdb.recommendations!('95396', 'tv')).toHaveLength(1);
		// Imports keep them, flagged, to look them up on AniList
		const kept = await tmdb.search('x', 'tv', { keepAnime: true });
		expect(kept.map((r) => [r.externalId, r.anime ?? false])).toEqual([
			['1', false],
			['2', true],
			['3', true]
		]);
		expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
			'/3/trending/tv/week',
			'/3/tv/95396/recommendations',
			'/3/search/tv'
		]);
	});

	it('AniList: search results say which season or special they are (#179)', async () => {
		const m = (id: number, format: string, edges: [string, number, string, number?][] = []) => ({
			id,
			type: 'ANIME',
			format,
			title: { romaji: `R${id}`, english: null, native: null },
			startDate: { year: 2023 },
			popularity: 9,
			coverImage: { large: null },
			isAdult: false,
			relations: {
				edges: edges.map(([relationType, nid, f, year = 2022]) => ({
					relationType,
					node: { id: nid, format: f, startDate: { year }, popularity: 1 }
				}))
			}
		});
		const { fetch } = fakeFetch([
			[
				'anilist',
				() =>
					json({
						data: {
							anime: {
								media: [
									m(1, 'TV', [['SEQUEL', 2, 'TV']]),
									m(2, 'TV', [['PREQUEL', 1, 'TV']]),
									// A movie before it is not a previous season
									m(3, 'TV', [['PREQUEL', 9, 'MOVIE']]),
									m(4, 'ONA', [['PARENT', 1, 'TV']]),
									// Nor is one released after it
									m(5, 'TV', [['PREQUEL', 6, 'ONA', 2024]])
								]
							},
							manga: { media: [] }
						}
					})
			]
		]);
		const results = await createAniListClient({ fetch, limiter: noWait }).search('x', 'anime');
		expect(results.map((r) => [r.externalId, r.seasonOf, r.sideOf])).toEqual([
			['1', undefined, undefined],
			['2', '1', undefined],
			['3', undefined, undefined],
			['4', undefined, '1'],
			['5', undefined, undefined]
		]);
	});

	it('AniList: recommendations skip removed media', async () => {
		const m = {
			id: 5114,
			type: 'ANIME',
			title: { romaji: 'Hagane', english: 'Fullmetal Alchemist', native: null },
			startDate: { year: 2009 },
			coverImage: { large: 'https://img/fma.jpg' },
			isAdult: false
		};
		const { fetch } = fakeFetch([
			[
				'anilist',
				() =>
					json({
						data: {
							Page: {
								media: [
									{
										id: 154587,
										recommendations: {
											nodes: [{ mediaRecommendation: null }, { mediaRecommendation: m }]
										}
									}
								]
							}
						}
					})
			]
		]);
		const client = createAniListClient({ fetch, limiter: noWait });
		expect(await client.recommendations!('154587', 'anime')).toMatchObject([
			{ provider: 'anilist', externalId: '5114', type: 'anime', title: 'Fullmetal Alchemist' }
		]);
	});

	it('AniList: lookups made together share a request, 50 ids at most', async () => {
		const asked: number[][] = [];
		const fetch: Fetch = async (_url, init) => {
			const { ids } = JSON.parse(String(init?.body)).variables as { ids: number[] };
			asked.push(ids);
			// Each work recommends the one numbered 1000 higher; 7 is unknown to AniList
			const media = ids
				.filter((id) => id !== 7)
				.map((id) => ({
					id,
					recommendations: {
						nodes: [
							{
								mediaRecommendation: {
									id: id + 1000,
									type: 'ANIME',
									title: { romaji: 'x' },
									startDate: { year: 2020 }
								}
							}
						]
					}
				}))
				.reverse();
			return json({ data: { Page: { media } } });
		};
		const client = createAniListClient({ fetch, limiter: noWait });
		const ids = Array.from({ length: 60 }, (_, i) => i + 1);
		const lists = await Promise.all([
			...ids.map((id) => client.recommendations!(String(id), id % 2 ? 'anime' : 'manga')),
			client.recommendations!('1', 'anime')
		]);
		expect(asked.map((a) => a.length)).toEqual([50, 11]);
		expect(lists.map((l) => l[0]?.externalId)).toEqual([
			...ids.map((id) => (id === 7 ? undefined : String(id + 1000))),
			'1001'
		]);
		// A later lookup asks again
		await client.recommendations!('2', 'manga');
		expect(asked.at(-1)).toEqual([2]);
	});

	it('AniList: a batch takes lookups until the rate limiter lets it start', async () => {
		const asked: number[][] = [];
		const fetch: Fetch = async (_url, init) => {
			asked.push(JSON.parse(String(init?.body)).variables.ids);
			return json({ data: { Page: { media: [] } } });
		};
		let start = () => {};
		const turn = new Promise<void>((r) => (start = r));
		let waits = 0;
		const limiter = () => (waits++, turn);
		const client = createAniListClient({ fetch, limiter });
		const first = client.recommendations!('1', 'anime');
		await expect.poll(() => waits).toBe(1);
		const late = client.recommendations!('2', 'anime');
		start();
		await Promise.all([first, late]);
		expect(asked).toEqual([[1, 2]]);
		expect(waits).toBe(1);
	});

	it('AniList: a failed batch fails each of its lookups, not the next one', async () => {
		let status = 400;
		const fetch: Fetch = async () => json({ data: { Page: { media: [] } } }, status);
		const client = createAniListClient({ fetch, limiter: noWait });
		const ask = () =>
			Promise.allSettled(['1', '2'].map((id) => client.recommendations!(id, 'anime')));
		expect((await ask()).map((r) => r.status)).toEqual(['rejected', 'rejected']);
		status = 200;
		expect((await ask()).map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
	});

	it("TMDB: upcoming works and a film's collection (#166)", async () => {
		const { fetch, calls } = fakeFetch([
			['/movie/603?', () => json({ id: 603, belongs_to_collection: { id: 2344 } })],
			[
				'/collection/2344',
				() =>
					json({
						parts: [
							{ id: 603, title: 'Matrix', release_date: '1999-03-30', poster_path: null },
							{ id: 624860, title: 'Matrix 5', release_date: '', poster_path: null }
						]
					})
			],
			['/discover/movie', () => json({ results: [{ id: 9, title: 'Soon', poster_path: null }] })]
		]);
		const tmdb = createTmdbClient({ apiKey: 'k', fetch, limiter: noWait });
		expect(await tmdb.sequels!('603', 'movie')).toMatchObject([
			{ externalId: '624860', year: null, releaseDate: null }
		]);
		expect(await tmdb.sequels!('1', 'tv')).toEqual([]);
		expect(await tmdb.upcoming!('movie')).toMatchObject([{ externalId: '9' }]);
		expect(new URL(calls.at(-1)!.url).searchParams.get('primary_release_date.gte')).toMatch(
			/^\d{4}-\d{2}-\d{2}$/
		);
	});

	it('AniList: sequels and adaptations, dated as precisely as known (#166)', async () => {
		const node = (id: number, startDate: object) => ({
			id,
			type: 'ANIME',
			title: { romaji: `A${id}`, english: null, native: null },
			startDate,
			coverImage: null,
			isAdult: false
		});
		const { fetch } = fakeFetch([
			[
				'anilist',
				() =>
					json({
						data: {
							Page: {
								media: [
									{
										id: 1,
										type: 'MANGA',
										startDate: { year: 2010 },
										relations: {
											edges: [
												{ relationType: 'PREQUEL', node: node(1, { year: 2020 }) },
												{ relationType: 'SEQUEL', node: node(2, { year: 2027, month: 4 }) },
												{
													relationType: 'ADAPTATION',
													node: node(3, { year: 2027, month: 1, day: 9 })
												},
												{ relationType: 'SPIN_OFF', node: node(4, { year: null }) }
											]
										}
									}
								]
							}
						}
					})
			]
		]);
		const client = createAniListClient({ fetch, limiter: noWait });
		expect((await client.sequels!('1', 'manga')).map((r) => [r.externalId, r.releaseDate])).toEqual(
			[
				['2', '2027-04'],
				['3', '2027-01-09'],
				['4', null]
			]
		);
	});

	it('AniList: relations of every season of a franchise, which way an adaptation points (#173)', async () => {
		const node = (id: number, type: string, year: number) => ({
			id,
			type,
			title: { romaji: `A${id}`, english: null, native: null },
			startDate: { year },
			coverImage: null,
			isAdult: false
		});
		const season = (id: number, year: number, edges: object[]) => ({
			id,
			type: 'ANIME',
			startDate: { year },
			relations: { edges }
		});
		const { fetch, calls } = fakeFetch([
			[
				'anilist',
				() =>
					json({
						data: {
							Page: {
								media: [
									season(10, 2023, [
										// The manga it is drawn from, listed as an ADAPTATION by AniList
										{ relationType: 'ADAPTATION', node: node(5, 'MANGA', 2020) },
										{ relationType: 'SEQUEL', node: node(11, 'ANIME', 2026) }, // its own season
										{ relationType: 'CHARACTER', node: node(6, 'ANIME', 2023) }
									]),
									season(11, 2026, [{ relationType: 'SIDE_STORY', node: node(7, 'ANIME', 2026) }])
								]
							}
						}
					})
			]
		]);
		const client = createAniListClient({ fetch, limiter: noWait });
		expect(
			(await client.related!(['10', '11'], 'anime')).map((r) => [r.externalId, r.relation])
		).toEqual([
			['5', 'source'],
			['7', 'side_story']
		]);
		expect(JSON.parse(String(calls[0].init?.body)).variables.ids).toEqual([10, 11]);
	});

	it("TMDB: a film's saga, numbered in release order (#173)", async () => {
		const { fetch } = fakeFetch([
			['/movie/2?', () => json({ id: 2, belongs_to_collection: { id: 9 } })],
			[
				'/collection/9',
				() =>
					json({
						parts: [
							{ id: 3, title: 'C', release_date: '', poster_path: null },
							{ id: 2, title: 'B', release_date: '2024-02-27', poster_path: null },
							{ id: 1, title: 'A', release_date: '2021-09-15', poster_path: null }
						]
					})
			]
		]);
		const tmdb = createTmdbClient({ apiKey: 'k', fetch, limiter: noWait });
		expect(
			(await tmdb.related!(['2'], 'movie')).map((r) => [r.externalId, r.relation, r.position])
		).toEqual([
			['1', 'collection', 1],
			['2', 'collection', 2],
			['3', 'collection', 3]
		]);
		expect(await tmdb.related!(['2'], 'tv')).toEqual([]);
	});

	it('Wikidata: what a work is based on and its adaptations, one id each (#173)', async () => {
		const row = (rel: string, kind: string, ids: Record<string, string>) => ({
			rel: { value: `http://www.wikidata.org/entity/${rel}` },
			kind: { value: kind },
			...Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, { value: v }]))
		});
		const { fetch, calls } = fakeFetch([
			[
				'query.wikidata.org',
				() =>
					json({
						results: {
							bindings: [
								row('Q1', 'source', { book: 'OL1M' }), // an edition id: skipped
								row('Q1', 'source', { book: 'OL893415W' }),
								row('Q1', 'source', { book: 'OL2W' }), // same item again
								row('Q2', 'adaptation', { tv: '90228', book: 'OL3W' }),
								row('Q3', 'adaptation', {}) // no id we know
							]
						}
					})
			]
		]);
		const wikidata = createWikidataClient({ fetch, limiter: noWait });
		expect(await wikidata.basedOn('movie', '438631')).toEqual([
			{ relation: 'source', type: 'book', id: 'OL893415W' },
			{ relation: 'adaptation', type: 'tv', id: '90228' }
		]);
		expect(new URL(calls[0].url).searchParams.get('query')).toContain('wdt:P4947 "438631"');
	});

	it('Open Library: weekly trending works', async () => {
		const { fetch } = fakeFetch([
			[
				'/trending/weekly.json',
				() =>
					json({
						works: [
							{ key: '/works/OL893414W', title: 'Dune', first_publish_year: 1965, cover_i: 7 }
						]
					})
			]
		]);
		const client = createOpenLibraryClient({ fetch, limiter: noWait });
		expect(await client.trending()).toMatchObject([
			{
				externalId: 'OL893414W',
				title: 'Dune',
				year: 1965,
				posterUrl: expect.stringContaining('7-M')
			}
		]);
	});
});

describe('person pages (#159) and episode credits (#160)', () => {
	it('TMDB: a person with their cast and kept crew works, newest first, anime left out', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/person/525',
				() =>
					json({
						id: 525,
						name: 'Christopher Nolan',
						profile_path: '/n.jpg',
						biography: 'Réalisateur.',
						birthday: '1970-07-30',
						combined_credits: {
							cast: [
								{
									id: 1,
									media_type: 'movie',
									title: 'Cameo',
									release_date: '2005-01-01',
									poster_path: null,
									character: 'Himself'
								}
							],
							crew: [
								{
									id: 2,
									media_type: 'movie',
									title: 'Inception',
									release_date: '2010-07-15',
									poster_path: '/i.jpg',
									job: 'Director'
								},
								{
									id: 2,
									media_type: 'movie',
									title: 'Inception',
									release_date: '2010-07-15',
									poster_path: '/i.jpg',
									job: 'Writer'
								},
								{
									id: 2,
									media_type: 'movie',
									title: 'Inception',
									release_date: '2010-07-15',
									poster_path: '/i.jpg',
									job: 'Director'
								},
								{
									id: 3,
									media_type: 'movie',
									title: 'Oppenheimer',
									release_date: '2023-07-19',
									poster_path: null,
									job: 'Director'
								},
								{
									id: 4,
									media_type: 'tv',
									name: 'Show',
									first_air_date: '2015-01-01',
									poster_path: null,
									job: 'Creator'
								},
								{
									id: 5,
									media_type: 'movie',
									title: 'Coffee',
									release_date: '2020-01-01',
									poster_path: null,
									job: 'Catering'
								},
								{
									id: 6,
									media_type: 'tv',
									name: 'Anime',
									poster_path: null,
									genre_ids: [16],
									origin_country: ['JP'],
									job: 'Director'
								}
							]
						}
					})
			]
		]);
		const person = await createTmdbClient({ apiKey: 'k', fetch, limiter: noWait }).person!('525');
		expect(new URL(calls[0].url).searchParams.get('append_to_response')).toBe('combined_credits');
		expect(person).toMatchObject({
			name: 'Christopher Nolan',
			image: 'https://image.tmdb.org/t/p/w342/n.jpg',
			bio: 'Réalisateur.',
			birthday: '1970-07-30'
		});
		expect(person!.works.map((w) => [w.title, w.type, w.role, w.year, w.character])).toEqual([
			['Oppenheimer', 'movie', 'director', 2023, null],
			['Show', 'tv', 'creator', 2015, null],
			['Inception', 'movie', 'director', 2010, null],
			['Inception', 'movie', 'writer', 2010, null],
			// Playing himself: an appearance, not a role (#181)
			['Cameo', 'movie', 'self', 2005, null]
		]);
	});

	it("TMDB: an episode's full credits, regulars before guests", async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/credits',
				() =>
					json({
						cast: [{ id: 1, name: 'Lead', profile_path: null, character: 'Hero', order: 0 }],
						guest_stars: [
							{ id: 2, name: 'Guest', profile_path: null, character: 'Rival', order: 0 }
						],
						crew: [{ id: 3, name: 'Kim', profile_path: null, job: 'Director' }]
					})
			]
		]);
		const credits = await createTmdbClient({ apiKey: 'k', fetch, limiter: noWait }).episodeCredits!(
			'95396',
			1,
			3
		);
		expect(calls[0].url).toContain('/tv/95396/season/1/episode/3/credits');
		expect(credits).toEqual({
			v: 2,
			full: true,
			crew: [{ id: '3', name: 'Kim', image: null, roles: ['director'] }],
			cast: [
				{ id: '1', name: 'Lead', image: null, role: 'Hero' },
				{ id: '2', name: 'Guest', image: null, role: 'Rival', guest: true }
			]
		});
	});

	it('AniList: staff works by kept role and voice roles with their characters', async () => {
		const media = (id: number, year: number, extra = {}) => ({
			id,
			type: 'ANIME',
			title: { romaji: `Work ${id}`, english: null, native: null },
			startDate: { year, month: 1, day: 1 },
			coverImage: null,
			isAdult: false,
			...extra
		});
		const { fetch } = fakeFetch([
			[
				'anilist',
				() =>
					json({
						data: {
							Page: {
								staff: [
									{
										id: 95869,
										name: { full: 'Atsumi Tanezaki' },
										image: { large: 'https://img/large.jpg' },
										description: 'Voice actress.',
										dateOfBirth: { year: 1989, month: 9, day: 27 },
										staffMedia: {
											edges: [
												{ staffRole: 'Theme Song Performance', node: media(1, 2020) },
												{ staffRole: 'Director', node: media(2, 2022) }
											]
										},
										characterMedia: {
											edges: [
												{
													characters: [{ name: { full: 'Frieren' } }],
													node: media(154587, 2023)
												},
												{ characters: [null], node: media(3, 2019, { isAdult: true }) }
											]
										}
									}
								]
							}
						}
					})
			]
		]);
		const person = await createAniListClient({ fetch, limiter: noWait }).person!('95869');
		expect(person).toMatchObject({
			name: 'Atsumi Tanezaki',
			image: 'https://img/large.jpg',
			bio: 'Voice actress.',
			birthday: '1989-09-27'
		});
		expect(person!.works.map((w) => [w.externalId, w.role, w.character])).toEqual([
			['154587', 'voice', 'Frieren'],
			['2', 'director', null]
		]);
	});

	it('Open Library: the author and their works from the search index', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/authors/OL79034A.json',
				() =>
					json({ name: 'Frank Herbert', bio: { value: 'Writer.' }, birth_date: '8 October 1920' })
			],
			[
				'/search.json',
				() =>
					json({
						docs: [{ key: '/works/OL893414W', title: 'Dune', first_publish_year: 1965, cover_i: 1 }]
					})
			]
		]);
		const person = await createOpenLibraryClient({ fetch, limiter: noWait }).person!('OL79034A');
		const search = new URL(calls.find((c) => c.url.includes('/search.json'))!.url);
		expect(search.searchParams.get('q')).toBe('author_key:OL79034A');
		expect(search.searchParams.get('sort')).toBe('new');
		expect(person).toMatchObject({
			name: 'Frank Herbert',
			bio: 'Writer.',
			birthday: '1920',
			image: 'https://covers.openlibrary.org/a/olid/OL79034A-L.jpg?default=false'
		});
		expect(person!.works).toEqual([
			expect.objectContaining({ externalId: 'OL893414W', role: 'author', year: 1965 })
		]);
	});
});

describe('provider ratings (#165)', () => {
	it('normalises every scale to 100 and leaves thin ones out', () => {
		expect(providerRating('tmdb', 7.84, 10, 12_400, 'u')).toEqual([
			{ source: 'tmdb', score: 78.4, votes: 12_400, url: 'u' }
		]);
		expect(providerRating('anilist', 88, 100, null, 'u')[0].score).toBe(88);
		expect(providerRating('openlibrary', 4.2, 5, 30, 'u')[0].score).toBe(84);
		// No score, nobody voted, too few votes
		expect(providerRating('tmdb', 0, 10, 0, 'u')).toEqual([]);
		expect(providerRating('anilist', null, 100, 5000, 'u')).toEqual([]);
		expect(providerRating('openlibrary', 5, 5, RATING_MIN_VOTES - 1, 'u')).toEqual([]);
	});

	it('TMDB: a movie follows its French release, not "Released" after a premiere (#178)', async () => {
		const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
		const movie = (release_dates: object[]) => ({
			id: 1,
			title: 'Avengers : Doomsday',
			status: 'Released',
			release_date: '2026-12-15',
			poster_path: null,
			backdrop_path: null,
			release_dates: { results: release_dates }
		});
		const fr = (...dates: [number, string][]) => ({
			iso_3166_1: 'FR',
			release_dates: dates.map(([type, d]) => ({ type, release_date: `${d}T00:00:00.000Z` }))
		});
		const get = async (body: object) => {
			const { fetch, calls } = fakeFetch([['/movie/1', () => json(body)]]);
			const r = await createTmdbClient({ apiKey: 'k', fetch, limiter: noWait }).get('1', 'movie');
			expect(new URL(calls[0].url).searchParams.get('append_to_response')).toContain(
				'release_dates'
			);
			return r?.media;
		};
		// A premiere abroad, in theatres here tomorrow: not out yet
		const soon = await get(
			movie([
				{ iso_3166_1: 'US', release_dates: [] },
				fr([1, '2026-12-10'], [3, tomorrow], [4, '2027-03-01'])
			])
		);
		expect([soon?.status, soon?.startDate, soon?.extra?.primaryRelease]).toEqual([
			'announced',
			tomorrow,
			'2026-12-15'
		]);
		// Only digital here, already out
		expect((await get(movie([fr([4, '2026-12-16'])])))?.status).toBe('finished');
		// Nothing for France: the primary date
		const none = await get(movie([]));
		expect([none?.status, none?.startDate]).toEqual(['finished', '2026-12-15']);
		expect((await get({ ...movie([fr([3, tomorrow])]), status: 'Canceled' }))?.status).toBe(
			'cancelled'
		);
	});

	it('TMDB: people playing themselves are appearances, not acting roles (#181)', async () => {
		expect(
			['Self', 'Self – Director', 'Himself (archive footage)', 'herself - Host', 'Lui-même'].every(
				isSelf
			)
		).toBe(true);
		expect(['Selfie Girl', 'Tony Stark', '', null].some(isSelf)).toBe(false);
		const { fetch } = fakeFetch([
			[
				'/person/19271',
				() =>
					json({
						id: 19271,
						name: 'Anthony Russo',
						profile_path: null,
						combined_credits: {
							cast: [
								{ id: 1, media_type: 'movie', title: 'Premiere', character: 'Self – Director' },
								{
									id: 2,
									media_type: 'tv',
									name: 'Talk show',
									character: 'Guest',
									genre_ids: [10767]
								},
								{ id: 3, media_type: 'movie', title: 'Short', character: 'Waiter' }
							]
						}
					})
			],
			[
				'/movie/5',
				() =>
					json({
						id: 5,
						title: 'Making of',
						poster_path: null,
						backdrop_path: null,
						credits: { cast: [{ id: 9, name: 'A', profile_path: null, character: 'Himself' }] }
					})
			]
		]);
		const tmdb = createTmdbClient({ apiKey: 'k', fetch, limiter: noWait });
		const person = await tmdb.person!('19271');
		expect(person?.works.map((w) => [w.title, w.role, w.character])).toEqual([
			['Premiere', 'self', null],
			['Talk show', 'self', null],
			['Short', 'cast', 'Waiter']
		]);
		const making = await tmdb.get('5', 'movie');
		const cast = (making?.media.extra?.credits as Credits | undefined)?.cast;
		expect(cast?.map((c) => c.role)).toEqual([null]);
	});

	it('TMDB: the English title and synopsis from the translations (#180)', () => {
		const tr = (
			iso_639_1: string,
			iso_3166_1: string,
			data: { title?: string; overview?: string }
		) => ({
			iso_639_1,
			iso_3166_1,
			data
		});
		expect(
			englishOf({
				original_language: 'fr',
				translations: {
					translations: [
						tr('en', 'GB', { title: 'UK title' }),
						tr('en', 'US', { title: 'Dune: Part Three', overview: '<p>Paul…</p>' }),
						tr('de', 'DE', { title: 'Dune: Teil drei' })
					]
				}
			})
		).toEqual({ title: 'Dune: Part Three', overview: 'Paul…' });
		// English works: their own title when the translation leaves it empty
		expect(
			englishOf({
				original_language: 'en',
				original_title: 'Avengers: Doomsday',
				translations: { translations: [tr('en', 'US', { title: '', overview: '' })] }
			})
		).toEqual({ title: 'Avengers: Doomsday' });
		expect(englishOf({ original_language: 'ja' })).toEqual({});
	});

	it('TMDB: the trailer to show, French trailers first (#184)', () => {
		const v = (key: string, more: object) => ({ site: 'YouTube', key, type: 'Trailer', ...more });
		expect(
			pickTrailer([
				v('teaser-fr', { type: 'Teaser', iso_639_1: 'fr' }),
				v('vimeo', { site: 'Vimeo', iso_639_1: 'fr' }),
				v('en', { iso_639_1: 'en', official: true }),
				v('fr-fan', { iso_639_1: 'fr', official: false }),
				v('fr-old', { iso_639_1: 'fr', official: true, published_at: '2025-01-01' }),
				v('fr-new', { iso_639_1: 'fr', official: true, published_at: '2026-01-01' })
			])
		).toEqual({ site: 'youtube', key: 'fr-new' });
		expect(pickTrailer([v('clip', { type: 'Clip' })])).toBeNull();
		expect(pickTrailer(undefined)).toBeNull();
	});

	it('TMDB: where to watch in a country, by kind, one row per service (#183)', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/movie/7/watch/providers',
				() =>
					json({
						results: {
							US: { link: 'https://tmdb/us', flatrate: [{ provider_name: 'Max' }] },
							FR: {
								link: 'https://www.themoviedb.org/movie/7/watch?locale=FR',
								flatrate: [
									{ provider_name: 'Netflix', logo_path: '/n.jpg', display_priority: 2 },
									{ provider_name: 'Canal+', logo_path: null, display_priority: 1 },
									{ provider_name: 'Netflix Standard with Ads', display_priority: 3 }
								],
								rent: [{ provider_name: 'Apple TV' }],
								buy: [{ provider_name: 'Apple TV' }]
							}
						}
					})
			],
			['/movie/8/watch/providers', () => json({ results: {} })]
		]);
		const tmdb = createTmdbClient({ apiKey: 'k', fetch, limiter: noWait });
		const found = await tmdb.watch!('7', 'movie', 'FR');
		expect(found?.link).toBe('https://www.themoviedb.org/movie/7/watch?locale=FR');
		expect(found?.options.map((o) => [o.kind, o.name, o.logo])).toEqual([
			['stream', 'Canal+', null],
			['stream', 'Netflix', 'https://image.tmdb.org/t/p/w92/n.jpg'],
			['rent', 'Apple TV', null],
			['buy', 'Apple TV', null]
		]);
		expect(await tmdb.watch!('8', 'movie', 'FR')).toBeNull();
		expect(calls).toHaveLength(2);
	});

	it('TMDB: vote average and count from the details request', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/movie/438631',
				() =>
					json({
						id: 438631,
						title: 'Dune',
						poster_path: null,
						backdrop_path: null,
						vote_average: 7.8,
						vote_count: 12_400
					})
			]
		]);
		const result = await createTmdbClient({ apiKey: 'k', fetch, limiter: noWait }).get(
			'438631',
			'movie'
		);
		expect(calls).toHaveLength(1);
		expect(result?.media.extra?.ratings).toEqual([
			{
				source: 'tmdb',
				score: 78,
				votes: 12_400,
				url: 'https://www.themoviedb.org/movie/438631'
			}
		]);
	});

	it('AniList: the weighted score, else the mean, with its members', async () => {
		const media = {
			id: 1,
			type: 'MANGA',
			format: 'MANGA',
			status: 'FINISHED',
			title: { romaji: 'X', english: null, native: null },
			synonyms: [],
			startDate: {},
			endDate: {},
			isAdult: false,
			meanScore: 71,
			averageScore: null,
			popularity: 2048,
			siteUrl: 'https://anilist.co/manga/1'
		};
		const { fetch, calls } = fakeFetch([['anilist', () => json({ data: { Media: media } })]]);
		const result = await createAniListClient({ fetch, limiter: noWait }).get('1', 'manga');
		expect(String(calls[0].init?.body)).toMatch(/popularity .*averageScore meanScore/s);
		expect(result?.media.extra?.ratings).toEqual([
			{ source: 'anilist', score: 71, votes: 2048, url: 'https://anilist.co/manga/1' }
		]);
	});

	it("Open Library: readers' stars from the search index, no extra request", async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/works/OL1W.json',
				() => json({ key: '/works/OL1W', type: { key: '/type/work' }, title: 'Dune' })
			],
			[
				'/search.json',
				() =>
					json({
						docs: [{ key: '/works/OL1W', title: 'Dune', ratings_average: 4.25, ratings_count: 312 }]
					})
			]
		]);
		const result = await createOpenLibraryClient({ fetch, limiter: noWait }).get('OL1W');
		expect(calls).toHaveLength(2);
		expect(calls[1].url).toContain('ratings_average');
		expect(result?.media.extra?.ratings).toEqual([
			{ source: 'openlibrary', score: 85, votes: 312, url: 'https://openlibrary.org/works/OL1W' }
		]);
	});
});

describe('book editions (#168)', () => {
	it('lists the editions, cover and page count first, chapters from a table of contents', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/works/OL2577482W/editions.json',
				() =>
					json({
						entries: [
							{
								key: '/books/OL62330730M',
								title: 'Der Letzte Wunsch',
								publishers: ['dtv'],
								publish_date: '20.01.2020',
								languages: [{ key: '/languages/ger' }],
								covers: [15239396]
							},
							{
								key: '/books/OL26803794M',
								title: 'The Last Wish',
								subtitle: 'Introducing the Witcher',
								publishers: ['Orbit'],
								publish_date: 'Jul 18, 2017',
								number_of_pages: 352,
								languages: [{ key: '/languages/eng' }],
								covers: [-1, 8458308],
								isbn_13: ['9780316438964'],
								physical_format: 'Paperback',
								table_of_contents: [
									{ level: 0, title: 'The Voice of Reason 1' },
									{ level: 0, title: 'The Witcher' },
									{ level: 1, title: 'I' },
									{ level: 0, title: 'A Grain of Truth' }
								]
							}
						]
					})
			]
		]);
		const editions = await createOpenLibraryClient({ fetch, limiter: noWait }).editions!(
			'OL2577482W'
		);
		expect(calls[0].url).toContain('limit=500');
		expect(editions).toEqual([
			{
				key: 'OL26803794M',
				title: 'The Last Wish: Introducing the Witcher',
				publisher: 'Orbit',
				date: 'Jul 18, 2017',
				year: 2017,
				languages: ['eng'],
				pages: 352,
				cover: 'https://covers.openlibrary.org/b/id/8458308-L.jpg',
				isbn: '9780316438964',
				format: 'Paperback',
				chapters: 3
			},
			expect.objectContaining({ key: 'OL62330730M', year: 2020, pages: null, chapters: null })
		]);
	});

	it('an ISBN lookup brings the edition it names, in the same request', async () => {
		const { fetch, calls } = fakeFetch([
			[
				'/search.json',
				() =>
					json({
						docs: [
							{
								key: '/works/OL2577482W',
								title: 'Ostatnie Życzenie',
								editions: {
									docs: [
										{
											key: '/books/OL26803794M',
											title: 'The Last Wish',
											publisher: ['Orbit'],
											publish_date: ['Jul 18, 2017'],
											cover_i: 8458308,
											isbn: ['0316438960', '9780316438964']
										}
									]
								}
							}
						]
					})
			]
		]);
		const found = await createOpenLibraryClient({ fetch, limiter: noWait }).lookup!({
			isbn13: '9780316438964',
			title: 'The Last Wish'
		});
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toContain('editions.key');
		expect(found?.edition).toMatchObject({
			key: 'OL26803794M',
			title: 'The Last Wish',
			publisher: 'Orbit',
			year: 2017,
			isbn: '9780316438964',
			cover: 'https://covers.openlibrary.org/b/id/8458308-L.jpg'
		});
	});
});
