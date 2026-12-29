import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { withoutEpisodes, upsertMedia, type Providers } from '../catalogue';
import { listEntries } from '../library';
import { createDb } from '../db';
import { activityEvents, importJobs, libraryEntries, media, users } from '../db/schema';
import { createAniListClient } from '../providers/anilist';
import type { Fetch } from '../providers/http';
import { createOpenLibraryClient } from '../providers/openlibrary';
import type { ProviderMedia } from '../providers/types';
import { parseCsv, parseGoodreads } from './goodreads';
import { entryFor, latestImport, settleRow } from './match';
import { runImport, saveImportedEntry } from './run';
import type { ImportItem } from './types';

const noWait = async () => {};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('CSV', () => {
	it('handles quotes, commas, line breaks and CRLF', () => {
		expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\r\n\r\n')).toEqual([
			['a', 'b'],
			['x, y', 'say "hi"\nthere']
		]);
	});
});

describe('Goodreads export', () => {
	const csv = [
		'﻿Book Id,Title,Author,ISBN,ISBN13,My Rating,Number of Pages,Date Read,Exclusive Shelf,My Review,Private Notes,Read Count',
		'1,"Dune (Dune, #1)",Frank Herbert,"=""0441172717""","=""9780441172719""",5,658,2024/03/09,read,"Great, really.",,2',
		'2,Project Hail Mary,Andy Weir,"=""""","=""""",0,476,,currently-reading,,mine,0',
		'3,Some Book,Someone,,,0,,,favorites,,,0'
	].join('\n');

	it('maps shelves, ratings, dates and ISBNs', () => {
		const [dune, hail, other] = parseGoodreads(csv);
		expect(dune).toMatchObject({
			label: 'Dune (Dune, #1) — Frank Herbert',
			type: 'book',
			lookup: {
				isbn13: '9780441172719',
				isbn: '0441172717',
				title: 'Dune',
				author: 'Frank Herbert'
			},
			entry: {
				status: 'completed',
				progress: 658,
				score: 100,
				completedOn: '2024-03-09',
				repeatCount: 1,
				review: 'Great, really.'
			}
		});
		expect(hail.lookup).toMatchObject({ isbn13: undefined, isbn: undefined });
		expect(hail.entry).toMatchObject({
			status: 'in_progress',
			progress: 0,
			score: null,
			notes: 'mine'
		});
		expect(other.entry.status).toBe('planned');
	});

	it('rejects a file that is not a Goodreads export', () => {
		expect(() => parseGoodreads('name,age\nbob,3')).toThrow('goodreadsColumns');
	});
});

describe('AniList user lists', () => {
	const media = (id: number) => ({
		id,
		idMal: null,
		type: 'ANIME',
		format: 'TV',
		status: 'FINISHED',
		title: { romaji: `Romaji ${id}`, english: null, native: null },
		synonyms: [],
		description: null,
		startDate: { year: 2020, month: null, day: null },
		endDate: null,
		episodes: 12,
		duration: 24,
		chapters: null,
		volumes: null,
		coverImage: null,
		bannerImage: null,
		genres: [],
		isAdult: false,
		studios: { nodes: [] }
	});
	const entry = (id: number, over = {}) => ({
		status: 'COMPLETED',
		score: 85,
		progress: 12,
		progressVolumes: null,
		repeat: 0,
		notes: '',
		startedAt: { year: 2023, month: 1, day: 2 },
		completedAt: { year: 2023, month: 2, day: null },
		media: media(id),
		...over
	});

	it('reads every chunk, skips custom lists and unrated scores', async () => {
		const calls: number[] = [];
		const fetch: Fetch = async (_url, init) => {
			const { chunk } = JSON.parse(String(init?.body)).variables;
			calls.push(chunk);
			const lists =
				chunk === 1
					? [
							{
								isCustomList: false,
								entries: [entry(1), entry(2, { status: 'CURRENT', score: 0 })]
							},
							{ isCustomList: true, entries: [entry(1)] }
						]
					: [{ isCustomList: false, entries: [entry(3, { status: 'PLANNING' })] }];
			return json({ data: { MediaListCollection: { hasNextChunk: chunk === 1, lists } } });
		};
		const items = await createAniListClient({ fetch, limiter: noWait }).userList(
			'someone',
			'anime'
		);

		expect(calls).toEqual([1, 2]);
		expect(items?.map((i) => [i.label, i.entry.status, i.entry.score])).toEqual([
			['Romaji 1', 'completed', 85],
			['Romaji 2', 'in_progress', null],
			['Romaji 3', 'planned', 85]
		]);
		expect(items?.[0].entry).toMatchObject({ startedOn: '2023-01-02', completedOn: '2023-02-01' });
		expect(items?.[0].media?.externalIds).toEqual([{ provider: 'anilist', externalId: '1' }]);
	});

	it('returns null for a private or unknown profile', async () => {
		const fetch: Fetch = async () =>
			json(
				{ errors: [{ message: 'Private User', status: 404 }], data: { MediaListCollection: null } },
				404
			);
		expect(await createAniListClient({ fetch, limiter: noWait }).userList('x', 'manga')).toBeNull();
	});
});

describe('Open Library lookup', () => {
	it('tries the ISBN first, then title and author', async () => {
		const queries: string[] = [];
		const fetch: Fetch = async (url) => {
			const q = new URL(String(url)).searchParams.get('q')!;
			queries.push(q);
			const docs = q.startsWith('title:')
				? [
						{
							key: '/works/OL1W',
							title: 'Dune',
							author_name: ['Frank Herbert'],
							number_of_pages_median: 600
						}
					]
				: [];
			return json({ docs });
		};
		const found = await createOpenLibraryClient({ fetch, limiter: noWait }).lookup!({
			isbn13: '9780441172719',
			title: 'Dune: Deluxe!',
			author: 'Frank Herbert'
		});
		expect(queries).toEqual(['isbn:9780441172719', 'title:(Dune  Deluxe) author:(Frank Herbert)']);
		expect(found?.externalIds).toEqual([{ provider: 'openlibrary', externalId: 'OL1W' }]);
		expect(found?.media).toMatchObject({ title: 'Dune', totalUnits: 600 });
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('runImport', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	let userId = '';
	const mediaIds: number[] = [];

	const anime = (n: number): ProviderMedia => ({
		media: {
			type: 'anime',
			title: `Anime ${run} ${n}`,
			status: n === 1 ? 'releasing' : 'finished',
			totalUnits: 12,
			runtimeMinutes: 24
		},
		externalIds: [{ provider: 'anilist', externalId: `test-${run}-${n}` }],
		titles: []
	});
	const entry = {
		status: 'completed' as const,
		progress: 12,
		progressSecondary: 0,
		score: 80,
		startedOn: null,
		completedOn: '2024-05-01',
		repeatCount: 0,
		review: null,
		notes: null
	};
	const providers = {
		book: {
			name: 'openlibrary',
			client: {
				types: ['book'],
				search: async () => [],
				get: async () => null,
				lookup: async ({ title }: { title: string }) =>
					title === `Known ${run}`
						? {
								media: { type: 'book', title: `Book ${run}` },
								externalIds: [{ provider: 'openlibrary', externalId: `test-${run}-book` }],
								titles: [],
								edition: {
									key: `OL${run}M`,
									title: 'Known (pocket)',
									publisher: null,
									date: null,
									year: 2001,
									languages: ['eng'],
									pages: null,
									cover: null,
									isbn: '9780000000002',
									format: null,
									chapters: null
								}
							}
						: null
			}
		}
	} as unknown as Providers;

	afterAll(async () => {
		const ids = await db
			.select({ id: libraryEntries.mediaId })
			.from(libraryEntries)
			.where(eq(libraryEntries.userId, userId));
		await db.delete(users).where(eq(users.id, userId));
		await db.delete(media).where(inArray(media.id, [...mediaIds, ...ids.map((i) => i.id)]));
		await db.$client.end();
	});

	it('adds new entries, keeps existing ones, lists unmatched rows and can be replayed', async () => {
		[{ id: userId }] = await db
			.insert(users)
			.values({ email: `imp-${run}@test.vulu`, username: `imp_${run}` })
			.returning({ id: users.id });
		const items: ImportItem[] = [
			{ label: 'A1', type: 'anime', media: anime(1), entry },
			{ label: 'A2', type: 'anime', media: anime(2), entry },
			{
				label: 'Known',
				type: 'book',
				lookup: { title: `Known ${run}` }, // per run: lookups are cached
				entry: { ...entry, progress: 300 }
			},
			{ label: 'Lost — Nobody', type: 'book', lookup: { title: 'Lost' }, entry }
		];
		const newJob = async () =>
			(
				await db
					.insert(importJobs)
					.values({ userId, source: 'anilist' })
					.returning({ id: importJobs.id })
			)[0].id;

		// The user already follows A2, differently
		const a2 = await upsertMedia(db, anime(2));
		mediaIds.push(a2);
		await db.insert(libraryEntries).values({ userId, mediaId: a2, status: 'paused', progress: 3 });

		const importId = await newJob();
		const stats = await runImport(db, providers, { importId, userId, source: 'anilist', items });
		expect(stats).toEqual({ total: 4, imported: 2, kept: 1, unmatched: 1 });

		const [job] = await db.select().from(importJobs).where(eq(importJobs.id, importId));
		expect(job.status).toBe('done');
		expect(job.unmatched).toMatchObject([
			{ label: 'Lost — Nobody', type: 'book', reason: 'not_found' }
		]);

		const entries = await db.select().from(libraryEntries).where(eq(libraryEntries.userId, userId));
		expect(entries.find((e) => e.mediaId === a2)).toMatchObject({ status: 'paused', progress: 3 });
		// The book found by ISBN keeps the edition read (#168)
		expect(entries.find((e) => e.progress === 300)?.edition).toMatchObject({
			key: `OL${run}M`,
			isbn: '9780000000002'
		});

		const events = await db.select().from(activityEvents).where(eq(activityEvents.userId, userId));
		const a1Events = events.filter((e) => e.mediaId !== a2 && e.amount === 12);
		expect(a1Events[0]).toMatchObject({ kind: 'episode', minutes: 288, source: 'import' });
		expect(a1Events[0].occurredAt.toISOString().slice(0, 10)).toBe('2024-05-01');

		// The airing anime (A1) is queued for an episode sync, the finished one is not
		const a1 = entries.find((e) => e.mediaId !== a2 && e.progress === 12)!.mediaId;
		expect(await withoutEpisodes(db, userId)).toEqual([a1]);

		// Replaying the same import changes nothing
		await runImport(db, providers, { importId: await newJob(), userId, source: 'anilist', items });
		const after = await db.select().from(activityEvents).where(eq(activityEvents.userId, userId));
		expect(after).toHaveLength(events.length);
	});

	it('attaches an unmatched row to the work picked, with its score and dates, once', async () => {
		const id = await upsertMedia(db, anime(9));
		mediaIds.push(id);
		const row = { label: 'Lost', type: 'anime' as const, reason: 'not_found', id: 'r1', entry };
		const [job] = await db
			.insert(importJobs)
			.values({
				userId,
				source: 'mal',
				status: 'done',
				stats: { total: 2, imported: 0, kept: 0, unmatched: 2 },
				unmatched: [row, { ...row, id: 'r2' }],
				finishedAt: new Date()
			})
			.returning({ id: importJobs.id });
		// Someone else's import is out of reach
		expect(await settleRow(db, randomUUID(), job.id, 'r1', id)).toBeNull();
		expect(await settleRow(db, userId, job.id, 'r1', id)).toBe('imported');
		expect(await settleRow(db, userId, job.id, 'r1', id)).toBeNull();
		const [saved] = await db.select().from(libraryEntries).where(eq(libraryEntries.mediaId, id));
		expect(saved).toMatchObject({ score: 80, completedOn: '2024-05-01', progress: 12 });
		expect(await settleRow(db, userId, job.id, 'r2', null)).toBe('ignored');
		expect(await latestImport(db, userId)).toMatchObject({
			id: job.id,
			left: 0,
			stats: { imported: 1, unmatched: 1 }
		});
	});

	it('drops the count of another unit when the row lands on another type', () => {
		expect(entryFor(entry, 'tv', 'anime').progress).toBe(12);
		expect(entryFor(entry, 'movie', 'tv')).toMatchObject({ progress: 0, score: 80 });
	});

	it('dates the journal of an in-progress show with its last day seen, not today', async () => {
		const id = await upsertMedia(db, anime(3));
		mediaIds.push(id);
		const shown = { ...entry, status: 'in_progress' as const, progress: 5, score: null };
		const saved = { ...shown, startedOn: '2024-03-03', completedOn: '2024-04-02' };
		await saveImportedEntry(db, userId, id, 'trakt', saved);
		const [row] = await db.select().from(libraryEntries).where(eq(libraryEntries.mediaId, id));
		expect(row).toMatchObject({ startedOn: '2024-03-03', completedOn: null });
		const [ev] = await db.select().from(activityEvents).where(eq(activityEvents.mediaId, id));
		expect(ev.occurredAt.toISOString().slice(0, 10)).toBe('2024-04-02');
	});

	it('sorts an entry imported without any date last by last seen', async () => {
		const id = await upsertMedia(db, anime(4));
		mediaIds.push(id);
		const undated = { ...entry, startedOn: null, completedOn: null };
		await saveImportedEntry(db, userId, id, 'trakt', undated);
		const list = await listEntries(db, userId, { sort: 'seen' });
		// After the entry dated 2024-04-02 above, though imported later
		const pos = (pred: (e: (typeof list)[number]) => boolean) => list.findIndex(pred);
		expect(pos((e) => e.mediaId === id)).toBeGreaterThan(pos((e) => e.progress === 5));
	});

	it('imports the seasons of a franchise as one entry, fetching the franchise once', async () => {
		const id = (n: number) => `fr-${run}-${n}`;
		const season = (n: number): ProviderMedia => ({
			media: { type: 'anime', title: `Season ${run} ${n}`, extra: { format: 'TV' } },
			externalIds: [{ provider: 'anilist', externalId: id(n) }],
			titles: []
		});
		const asked: string[] = [];
		const franchise: ProviderMedia = {
			media: { type: 'anime', title: `Franchise ${run}`, status: 'finished', totalUnits: 24 },
			externalIds: [1, 2].map((n) => ({ provider: 'anilist' as const, externalId: id(n) })),
			titles: [],
			seasons: [1, 2].map((n) => ({
				number: n,
				anilistId: id(n),
				title: null,
				airDate: null,
				status: 'finished' as const,
				episodeCount: 12,
				posterUrl: null
			}))
		};
		const withAnime = {
			...providers,
			anime: {
				name: 'anilist',
				client: {
					get: async (externalId: string) => {
						asked.push(externalId);
						return franchise;
					}
				}
			}
		} as unknown as Providers;
		const job = (
			await db.insert(importJobs).values({ userId, source: 'mal' }).returning({ id: importJobs.id })
		)[0].id;
		const stats = await runImport(db, withAnime, {
			importId: job,
			userId,
			source: 'mal',
			items: [
				{
					label: 'S2',
					type: 'anime',
					media: season(2),
					entry: { ...entry, status: 'in_progress', progress: 5, score: 90, completedOn: null }
				},
				{ label: 'S1', type: 'anime', media: season(1), entry: { ...entry, score: 70 } }
			]
		});
		expect(stats).toEqual({ total: 2, imported: 2, kept: 0, unmatched: 0 });
		expect(asked).toEqual([id(2)]);
		const [m] = await db
			.select({ id: media.id, title: media.title })
			.from(media)
			.where(eq(media.title, `Franchise ${run}`));
		const entries = await db.select().from(libraryEntries).where(eq(libraryEntries.mediaId, m.id));
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			userId,
			status: 'in_progress',
			progress: 17,
			progressSecondary: 1,
			score: 90,
			notes: 'Saison 1 : 70/100'
		});
	});
});
