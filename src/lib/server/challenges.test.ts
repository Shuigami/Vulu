import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { ANONYMOUS_ID } from './guard';
import { challengeOf, challengeYears, setGoals } from './challenges';
import { createDb } from './db';
import { activityEvents, libraryEntries, media, users } from './db/schema';

describe('challengeYears', () => {
	it('offers next year in December only (Paris time)', () => {
		expect(challengeYears(new Date('2026-11-30T12:00:00Z'))).toEqual([2026]);
		expect(challengeYears(new Date('2026-11-30T23:30:00Z'))).toEqual([2026, 2027]);
		expect(challengeYears(new Date('2027-01-01T00:30:00Z'))).toEqual([2027]);
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('challenges in the database', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	let userId = '';
	let mediaIds: number[] = [];

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, [userId]));
		await db.delete(media).where(inArray(media.id, mediaIds));
		await db.$client.end();
	});

	it('counts the year in Paris time, without undated or hidden completions', async () => {
		[{ id: userId }] = await db
			.insert(users)
			.values({ email: `challenge-${run}@test.vulu`, username: `challenge_${run}` })
			.returning({ id: users.id });
		const rows = await db
			.insert(media)
			.values([
				{ type: 'book', title: `Open ${run}` },
				{ type: 'book', title: `Secret ${run}` },
				{ type: 'book', title: `Undated ${run}` }
			])
			.returning({ id: media.id });
		mediaIds = rows.map((r) => r.id);
		const [open, secret, undated] = mediaIds;
		await db.insert(libraryEntries).values([
			{ userId, mediaId: open, status: 'completed' },
			{ userId, mediaId: secret, status: 'completed', isPrivate: true },
			{ userId, mediaId: undated, status: 'completed' }
		]);
		await db.insert(activityEvents).values([
			// 23:30 UTC on 31 Dec 2026 is already 2027 in Paris
			{ userId, mediaId: open, kind: 'completed', occurredAt: new Date('2026-12-31T23:30:00Z') },
			{ userId, mediaId: secret, kind: 'completed', occurredAt: new Date('2027-03-01T12:00:00Z') },
			{
				userId,
				mediaId: undated,
				kind: 'completed',
				precision: 'unknown',
				occurredAt: new Date('2027-02-01T12:00:00Z')
			},
			// The year before: not counted
			{ userId, mediaId: open, kind: 'completed', occurredAt: new Date('2026-06-01T12:00:00Z') }
		]);

		await setGoals(db, userId, 2027, { book: 30, movie: 0, anime: 99_999 });
		expect(await challengeOf(db, userId, 2027, userId)).toEqual([
			{ type: 'anime', goal: 10_000, done: 0 },
			{ type: 'book', goal: 30, done: 2 }
		]);
		expect(await challengeOf(db, userId, 2027, ANONYMOUS_ID)).toEqual([
			{ type: 'anime', goal: 10_000, done: 0 },
			{ type: 'book', goal: 30, done: 1 }
		]);
		// Saving again replaces the year's goals
		await setGoals(db, userId, 2027, { manga: 12 });
		expect(await challengeOf(db, userId, 2027, userId)).toEqual([
			{ type: 'manga', goal: 12, done: 0 }
		]);
		expect(await challengeOf(db, userId, 2026, userId)).toEqual([]);
	});
});
