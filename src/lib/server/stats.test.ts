import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import {
	activityEvents,
	episodeRatings,
	episodes,
	libraryEntries,
	media,
	mediaExternalIds,
	users
} from './db/schema';
import { entriesCsv, exportData } from './export';
import { parseCsv } from './imports/goodreads';
import { defaultPeriod, parseFilters, periodDays, streaks, userStats, weekOf } from './stats';
import { countUndated, listEntries } from './library';

describe('filters and periods', () => {
	const now = new Date('2026-12-31T23:30:00Z'); // already 1 January 2027 in Paris

	it('reads types, period and month from the URL', () => {
		const f = parseFilters(
			new URLSearchParams('type=manga&type=anime&type=x&period=2026&mois=2026-03'),
			now
		);
		expect(f).toEqual({ types: ['anime', 'manga'], period: 2026, month: '2026-03' });
		expect(parseFilters(new URLSearchParams('period=2099&mois=2026-13'), now)).toEqual({
			types: [],
			period: '12m',
			month: null
		});
	});

	it('opens on everything while most finished works have no date', () => {
		expect(defaultPeriod({ undated: 7, finished: 8 })).toBe('all');
		expect(defaultPeriod({ undated: 4, finished: 8 })).toBe('12m');
		expect(defaultPeriod({ undated: 0, finished: 0 })).toBe('12m');
		expect(parseFilters(new URLSearchParams(), now, 'all').period).toBe('all');
		expect(parseFilters(new URLSearchParams('period=12m'), now, 'all').period).toBe('12m');
	});

	it('bounds periods in Paris days', () => {
		expect(periodDays('4w', now)).toEqual({ from: '2026-12-05', to: '2027-01-01' });
		expect(periodDays('12m', now)).toEqual({ from: '2026-02-01', to: '2027-01-01' });
		expect(periodDays(2025, now)).toEqual({ from: '2025-01-01', to: '2025-12-31' });
		expect(periodDays('all', now).from).toBeNull();
	});

	it('starts weeks on Monday', () => {
		expect(weekOf('2026-11-15')).toBe('2026-11-09'); // a Sunday
		expect(weekOf('2026-11-09')).toBe('2026-11-09');
	});

	it('finds the longest and the current streak', () => {
		const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-08', '2026-11-09'];
		expect(streaks(days, '2026-11-10')).toEqual({ longest: 3, current: 2 }); // not broken yet
		expect(streaks(days, '2026-11-11')).toEqual({ longest: 3, current: 0 });
		expect(streaks([], '2026-11-11')).toEqual({ longest: 0, current: 0 });
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('stats and export in the database', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const now = new Date('2026-11-10T12:00:00Z');
	let userId = '';
	let mediaIds: number[] = [];

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, [userId]));
		await db.delete(media).where(inArray(media.id, mediaIds));
		await db.$client.end();
	});

	it('sums the journal and exports the library', async () => {
		[{ id: userId }] = await db
			.insert(users)
			.values({ email: `stats-${run}@test.vulu`, username: `stats_${run}` })
			.returning({ id: users.id });
		const rows = await db
			.insert(media)
			.values([
				{
					type: 'movie',
					title: `Film, "${run}"`,
					runtimeMinutes: 120,
					extra: { genres: ['Drame'] }
				},
				{ type: 'manga', title: `Manga ${run}` }
			])
			.returning({ id: media.id });
		mediaIds = rows.map((r) => r.id);
		const [film, manga] = mediaIds;
		await db.insert(mediaExternalIds).values({
			mediaId: film,
			provider: 'tmdb',
			externalId: `t${run}`,
			isPrimary: true
		});
		await db.insert(libraryEntries).values([
			{ userId, mediaId: film, status: 'completed', score: 85, review: 'Bien,\nvraiment' },
			{ userId, mediaId: manga, status: 'in_progress', progress: 30 }
		]);
		await db.insert(activityEvents).values([
			{ userId, mediaId: film, kind: 'completed', minutes: 120, occurredAt: now },
			// A year ago: counted in totals, outside the monthly window
			{ userId, mediaId: film, kind: 'completed', occurredAt: new Date('2025-10-01T12:00:00Z') },
			{ userId, mediaId: manga, kind: 'chapter', amount: 30, occurredAt: now },
			// Undated, and dated to a year only (#102): in the totals, not in a month
			{ userId, mediaId: film, kind: 'completed', occurredAt: now, precision: 'unknown' },
			{ userId, mediaId: film, kind: 'completed', occurredAt: now, precision: 'year' }
		]);

		const all = await userStats(db, userId, { types: [], period: 'all', month: null }, now);
		expect(all.totals.minutes.movie).toBe(120);
		expect(all.totals.completed.movie).toBe(4);
		expect(all.totals.units.chapter).toBe(30);

		// 12 months: the year-old completion and the undated one are out of it
		const stats = await userStats(db, userId, undefined, now);
		expect(stats.totals.completed.movie).toBe(2);
		expect(stats.months).toHaveLength(12);
		expect(stats.months.at(-1)).toMatchObject({ month: '2026-11', completed: { movie: 1 } });
		expect(stats.months.reduce((n, p) => n + p.completed.movie, 0)).toBe(1);
		expect(stats.heatmap.find((d) => d.day === '2026-11-10')).toMatchObject({
			minutes: 120,
			units: 30
		});
		expect(stats.weeks.at(-1)).toMatchObject({ week: '2026-11-09', units: { manga: 30 } });
		expect(stats.streaks).toEqual({ longest: 1, current: 1 });
		expect(stats.scores).toEqual([]); // the 85 was not rated during the period
		expect(all.scores).toEqual([{ score: 85, count: 1 }]);
		expect(all.genres).toEqual([{ name: 'drama', count: 1 }]);
		expect(stats.calendar['2026-11-10'].posters.map((p) => p.mediaId).sort()).toEqual(
			[film, manga].sort()
		);
		expect(stats.hours.reduce((a, b) => a + b, 0)).toBe(2); // undated and year-only left out

		// Finished without a date: counted, and listed to be dated
		expect(await countUndated(db, userId)).toEqual({ undated: 1, finished: 1 });
		expect(await countUndated(db, userId, ['manga'])).toEqual({ undated: 0, finished: 0 });
		expect((await listEntries(db, userId, { undated: true })).map((e) => e.mediaId)).toEqual([
			film
		]);

		const mangaOnly = await userStats(
			db,
			userId,
			{ types: ['manga'], period: '4w', month: null },
			now
		);
		expect(mangaOnly.totals.completed.movie).toBe(0);
		expect(mangaOnly.totals.units.chapter).toBe(30);

		// Any media with episodes will do: no season, so the CSV shows "E3"
		const [ep] = await db
			.insert(episodes)
			.values({ mediaId: manga, number: 3, title: 'Trois' })
			.returning({ id: episodes.id });
		await db.insert(episodeRatings).values({ userId, episodeId: ep.id, score: 70 });

		const data = await exportData(db, userId, undefined, now);
		expect(data.entries[1].episodeRatings).toMatchObject([
			{ season: null, episode: 3, title: 'Trois', score: 70 }
		]);
		expect(data.entries).toHaveLength(2);
		expect(data.history).toHaveLength(5);
		const mangaExport = await exportData(db, userId, 'manga', now);
		expect(mangaExport.entries.map((e) => e.type)).toEqual(['manga']);
		expect(mangaExport.history).toHaveLength(1);
		const [header, ...lines] = parseCsv(entriesCsv(data.entries).slice(1)).filter(
			(r) => r.length > 1
		);
		const row = Object.fromEntries(header.map((h, i) => [h, lines[0][i]]));
		expect(lines[1][header.indexOf('episode_scores_100')]).toBe('E3=70');
		expect(row).toMatchObject({
			title: `Film, "${run}"`,
			score_100: '85',
			review: 'Bien,\nvraiment',
			tmdb: `t${run}`
		});
	});
});
