import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { importMedia, storeEpisodes, upsertMedia, type Providers } from './catalogue';
import { createDb } from './db';
import {
	activityEvents,
	episodes,
	episodeViews,
	libraryEntries,
	listItems,
	lists,
	media,
	mediaExternalIds,
	users
} from './db/schema';
import { animeToGroup, mergeEntries, mergeSeasons, type SeasonEntry } from './franchises';
import type { ProviderMedia } from './providers/types';

const entry = (over: Partial<SeasonEntry['entry']> = {}): SeasonEntry['entry'] => ({
	status: 'planned',
	score: null,
	progress: 0,
	repeatCount: 0,
	startedOn: null,
	completedOn: null,
	review: null,
	reviewSpoiler: false,
	notes: null,
	isFavorite: false,
	isPrivate: false,
	...over
});
// Three seasons of 12: ends at 12, 24, 36; the third one airing (30 aired)
const franchise = { aired: 30, total: 36, seasonEnds: [12, 24, 36] };
const part = (season: number, over: Partial<SeasonEntry['entry']>) => ({
	season,
	offset: (season - 1) * 12,
	count: 12,
	entry: entry(over)
});

describe('merging season entries', () => {
	it('goes as far as the last season started, earlier ones counted as seen', () => {
		const merged = mergeEntries(
			[
				part(1, {
					status: 'completed',
					progress: 12,
					score: 80,
					startedOn: '2024-01-01',
					completedOn: '2024-02-01'
				}),
				part(2, { status: 'in_progress', progress: 5, score: 60, startedOn: '2024-06-01' })
			],
			franchise
		);
		expect(merged).toMatchObject({
			status: 'in_progress',
			progress: 17,
			progressSecondary: 1,
			score: 60, // the latest season rated
			startedOn: '2024-01-01',
			completedOn: null,
			notes: 'Saison 1 : 80/100'
		});
	});

	it('completes the franchise once everything aired is seen', () => {
		const merged = mergeEntries(
			[
				part(2, { status: 'completed', progress: 12, completedOn: '2024-03-01' }),
				part(3, { status: 'in_progress', progress: 6, completedOn: null })
			],
			franchise
		);
		expect(merged).toMatchObject({
			status: 'completed',
			progress: 30,
			progressSecondary: 2,
			completedOn: '2024-03-01'
		});
	});

	it('keeps a finished season as in progress while a later one is out', () => {
		const merged = mergeEntries([part(1, { status: 'completed', progress: 12 })], franchise);
		expect(merged).toMatchObject({ status: 'in_progress', progress: 12 });
	});

	it('stays planned when nothing started, and keeps every text', () => {
		const merged = mergeEntries(
			[
				part(1, { review: 'Bien', isFavorite: true }),
				part(2, { notes: 'À voir', isPrivate: true, repeatCount: 2 })
			],
			franchise
		);
		expect(merged).toMatchObject({
			status: 'planned',
			progress: 0,
			review: 'Saison 1 :\nBien',
			notes: 'Saison 2 :\nÀ voir',
			isFavorite: true,
			isPrivate: true,
			repeatCount: 2
		});
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('merging season works into their franchise', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(activityEvents).where(inArray(activityEvents.mediaId, created.media));
		await db.delete(libraryEntries).where(inArray(libraryEntries.mediaId, created.media));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('moves entries, journal, views, lists and ids, then deletes the season work', async () => {
		const anilist = (n: number) => `fr-${run}-${n}`;
		// Before franchises: season 1 and season 2 were two works, with episodes without season
		const old = async (n: number) => {
			const id = await upsertMedia(db, {
				media: { type: 'anime', title: `Old ${run} ${n}`, totalUnits: 3, extra: { format: 'TV' } },
				externalIds: [{ provider: 'anilist', externalId: anilist(n) }],
				titles: [{ title: `Old ${run} ${n}`, locale: 'en' }]
			});
			created.media.push(id);
			await storeEpisodes(db, id, {
				upcomingOnly: false,
				seasons: [],
				episodes: [1, 2, 3].map((number) => ({
					seasonNumber: null,
					number,
					absoluteNumber: number,
					title: null,
					airDate: null,
					runtimeMinutes: 24
				}))
			});
			return id;
		};
		const s1 = await old(1);
		const s2 = await old(2);
		const episodeOf = async (mediaId: number, number: number) =>
			(
				await db
					.select({ id: episodes.id })
					.from(episodes)
					.where(and(eq(episodes.mediaId, mediaId), eq(episodes.number, number)))
			)[0].id;

		const [{ id: userId }] = await db
			.insert(users)
			.values({ email: `fr-${run}@test.vulu`, username: `fr_${run}` })
			.returning({ id: users.id });
		created.users.push(userId);
		await db.insert(libraryEntries).values([
			{ userId, mediaId: s1, status: 'completed', progress: 3, score: 70 },
			{ userId, mediaId: s2, status: 'in_progress', progress: 1, score: 90 }
		]);
		const s2e1 = await episodeOf(s2, 1);
		await db.insert(episodeViews).values({ userId, episodeId: s2e1 });
		await db
			.insert(activityEvents)
			.values({ userId, mediaId: s2, kind: 'episode', amount: 1, episodeId: s2e1 });
		const [list] = await db
			.insert(lists)
			.values({ userId, name: `List ${run}` })
			.returning({ id: lists.id });
		await db.insert(listItems).values({ listId: list.id, mediaId: s2, position: 0 });

		// The refresh turns season 1's work into the franchise (same primary id)
		const season = (number: number) => ({
			number,
			anilistId: anilist(number),
			title: `Old ${run} ${number}`,
			airDate: null,
			status: 'finished' as const,
			episodeCount: 3,
			posterUrl: null
		});
		const franchise = await upsertMedia(db, {
			media: { type: 'anime', title: `Old ${run} 1`, totalUnits: 6, totalUnitsSecondary: 2 },
			externalIds: [
				{ provider: 'anilist', externalId: anilist(1) },
				{ provider: 'anilist', externalId: anilist(2) }
			],
			titles: [],
			seasons: [season(1), season(2)]
		});
		expect(franchise).toBe(s1);
		await storeEpisodes(db, franchise, {
			upcomingOnly: false,
			seasons: [season(1), season(2)],
			episodes: [1, 2].flatMap((s) =>
				[1, 2, 3].map((number) => ({
					seasonNumber: s,
					number,
					absoluteNumber: (s - 1) * 3 + number,
					title: null,
					airDate: null,
					runtimeMinutes: 24
				}))
			)
		});

		expect(await mergeSeasons(db, franchise)).toBe(1);
		expect(await mergeSeasons(db, franchise)).toBe(0); // idempotent

		expect((await db.select().from(media).where(eq(media.id, s2))).length).toBe(0);
		const entries = await db.select().from(libraryEntries).where(eq(libraryEntries.userId, userId));
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			mediaId: franchise,
			status: 'in_progress',
			progress: 4,
			progressSecondary: 1,
			score: 90,
			notes: 'Saison 1 : 70/100'
		});
		// Season 2, episode 1 of the franchise inherits the view and the journal
		const [newEpisode] = await db
			.select({ id: episodes.id, absolute: episodes.absoluteNumber })
			.from(episodes)
			.innerJoin(episodeViews, eq(episodeViews.episodeId, episodes.id))
			.where(eq(episodeViews.userId, userId));
		expect(newEpisode.absolute).toBe(4);
		const [event] = await db
			.select({ mediaId: activityEvents.mediaId, episodeId: activityEvents.episodeId })
			.from(activityEvents)
			.where(eq(activityEvents.userId, userId));
		expect(event).toEqual({ mediaId: franchise, episodeId: newEpisode.id });
		const items = await db.select().from(listItems).where(eq(listItems.listId, list.id));
		expect(items.map((i) => i.mediaId)).toEqual([franchise]);
		const ids = await db
			.select({ externalId: mediaExternalIds.externalId, isPrimary: mediaExternalIds.isPrimary })
			.from(mediaExternalIds)
			.where(eq(mediaExternalIds.mediaId, franchise));
		expect(ids).toEqual(
			expect.arrayContaining([
				{ externalId: anilist(1), isPrimary: true },
				{ externalId: anilist(2), isPrimary: false }
			])
		);
		// Season 1's own episodes without season are gone, all numbered ones have a season
		const loose = await db
			.select()
			.from(episodes)
			.where(and(eq(episodes.mediaId, franchise), eq(episodes.number, 1)));
		expect(loose.every((e) => e.seasonId !== null)).toBe(true);
	});

	// One Piece stored as season 2 of MONSTERS, its prequel made 25 years later
	it.each(['prequel', 'series'] as const)(
		'gives a series back its work when its first season was a later prequel (%s imported)',
		async (asked) => {
			const [prequel, series] = [`fp-${run}-${asked}`, `fs-${run}-${asked}`];
			const ids = (id: string) => [
				{ provider: 'anilist' as const, externalId: id },
				{ provider: 'mal' as const, externalId: `m${id}` }
			];
			const season = (number: number, anilistId: string, airDate: string) => ({
				number,
				anilistId,
				title: anilistId,
				airDate,
				status: 'finished' as const,
				episodeCount: anilistId === prequel ? 1 : 3,
				posterUrl: null
			});
			const work = (id: string, airDate: string): ProviderMedia => ({
				media: { type: 'anime', title: id, startDate: airDate, extra: { format: 'TV' } },
				externalIds: ids(id),
				titles: [{ title: id, locale: 'en' }],
				seasons: [season(1, id, airDate)]
			});
			const works = [work(prequel, '2024-01-01'), work(series, '1999-10-20')];
			const id = await upsertMedia(db, {
				...works[0],
				externalIds: [...ids(prequel), ...ids(series)],
				titles: works.flatMap((w) => w.titles),
				seasons: [season(1, prequel, '2024-01-01'), season(2, series, '1999-10-20')]
			});
			created.media.push(id);
			await storeEpisodes(db, id, {
				upcomingOnly: false,
				seasons: [1, 2].map((number) => ({
					number,
					title: null,
					airDate: number === 1 ? '2024-01-01' : '1999-10-20',
					episodeCount: null,
					posterUrl: null
				})),
				episodes: [1, 2, 3, 4].map((n) => ({
					seasonNumber: n === 1 ? 1 : 2,
					number: n === 1 ? 1 : n - 1,
					absoluteNumber: n,
					title: null,
					airDate: null,
					runtimeMinutes: 24
				}))
			});
			const [{ id: userId }] = await db
				.insert(users)
				.values({ email: `fp-${asked}-${run}@test.vulu`, username: `fp_${asked}_${run}` })
				.returning({ id: users.id });
			created.users.push(userId);
			await db
				.insert(libraryEntries)
				.values({ userId, mediaId: id, status: 'in_progress', progress: 3, progressSecondary: 1 });
			const [seen] = await db
				.select({ id: episodes.id })
				.from(episodes)
				.where(and(eq(episodes.mediaId, id), eq(episodes.absoluteNumber, 3)));
			await db.insert(episodeViews).values({ userId, episodeId: seen.id });
			await db.insert(activityEvents).values([
				{ userId, mediaId: id, kind: 'episode', amount: 1, progressAfter: 1 },
				{ userId, mediaId: id, kind: 'episode', amount: 2, progressAfter: 3, episodeId: seen.id }
			]);
			expect(await animeToGroup(db)).toContain(id);

			const providers = {
				anime: {
					name: 'anilist',
					client: {
						types: ['anime'],
						search: async () => [],
						get: async (wanted: string) =>
							works.find((w) => w.externalIds[0].externalId === wanted) ?? null
					}
				}
			} as unknown as Providers;
			const refresh = { refresh: true };
			const imported = (await importMedia(
				db,
				providers,
				'anime',
				asked === 'prequel' ? prequel : series,
				refresh
			))!;
			created.media.push(imported);
			// The members' work is the series; the prequel, when asked for, another one
			expect(imported === id).toBe(asked === 'series');
			const row = await db.query.media.findFirst({ where: eq(media.id, id) });
			expect(row).toMatchObject({ title: series, startDate: '1999-10-20' });
			const owned = await db
				.select({ id: mediaExternalIds.externalId, primary: mediaExternalIds.isPrimary })
				.from(mediaExternalIds)
				.where(eq(mediaExternalIds.mediaId, id));
			expect(owned.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
				{ id: series, primary: true },
				{ id: `m${series}`, primary: false }
			]);
			const left = await db.select().from(episodes).where(eq(episodes.mediaId, id));
			expect(left.map((e) => e.absoluteNumber).sort()).toEqual([1, 2, 3]);
			expect(left.find((e) => e.id === seen.id)).toMatchObject({ number: 2, absoluteNumber: 2 });
			const [kept] = await db
				.select()
				.from(libraryEntries)
				.where(eq(libraryEntries.userId, userId));
			expect(kept).toMatchObject({ mediaId: id, progress: 2, progressSecondary: 0 });
			expect(
				await db.select().from(episodeViews).where(eq(episodeViews.userId, userId))
			).toHaveLength(1);
			const events = await db
				.select({ after: activityEvents.progressAfter })
				.from(activityEvents)
				.where(eq(activityEvents.userId, userId))
				.orderBy(activityEvents.id);
			expect(events.map((e) => e.after)).toEqual([null, 2]);

			// Done once: importing either again moves nothing
			await importMedia(db, providers, 'anime', series, refresh);
			const again = await importMedia(db, providers, 'anime', prequel, refresh);
			created.media.push(again!);
			expect(again).not.toBe(id);
			const [same] = await db
				.select()
				.from(libraryEntries)
				.where(eq(libraryEntries.userId, userId));
			expect(same.progress).toBe(2);
			expect(await animeToGroup(db)).not.toContain(id);
		}
	);
});
