import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { episodes, libraryEntries, media, users } from './db/schema';
import {
	pickReading,
	pickTonight,
	tonightCandidates,
	type ReadingCandidate,
	type TonightCandidate
} from './tonight';

const c = (over: Partial<TonightCandidate>): TonightCandidate => ({
	entryId: 1,
	mediaId: 1,
	type: 'tv',
	title: 'x',
	posterUrl: null,
	status: 'in_progress',
	progress: 0,
	totalUnits: null,
	runtimeMinutes: null,
	next: [],
	hasEpisodes: false,
	...over
});

describe('pickTonight', () => {
	it('fits episodes and movies in the time, never longer, ready episodes first', () => {
		const list = [
			c({ entryId: 1, type: 'movie', status: 'planned', runtimeMinutes: 42 }),
			c({ entryId: 2, type: 'movie', status: 'planned', runtimeMinutes: 120 }),
			c({ entryId: 3, type: 'movie', status: 'planned', runtimeMinutes: null }),
			c({ entryId: 4, hasEpisodes: true, next: [22, 22, 22] }),
			c({ entryId: 5, hasEpisodes: true, next: [] }),
			c({ entryId: 6, type: 'anime', progress: 10, totalUnits: 12 })
		];
		const picks = pickTonight(list, 45);
		expect(picks.map((p) => [p.entryId, p.count, p.minutes])).toEqual([
			[4, 2, 44],
			[6, 1, 24],
			[1, 1, 42]
		]);
		expect(picks.every((p) => p.minutes <= 45)).toBe(true);
		expect(pickTonight(list, 20)).toEqual([]);
	});
});

describe('pickReading', () => {
	const b = (over: Partial<ReadingCandidate>): ReadingCandidate => ({
		entryId: 1,
		mediaId: 1,
		type: 'book',
		title: 'x',
		posterUrl: null,
		status: 'in_progress',
		progress: 0,
		total: null,
		bookUnit: null,
		...over
	});
	it('counts the pages or chapters that fit, never past the end, in progress first', () => {
		const list = [
			b({ entryId: 1, status: 'planned', total: 300 }),
			b({ entryId: 2, type: 'manga', progress: 98, total: 100 }),
			b({ entryId: 3, bookUnit: 'chapters' }),
			b({ entryId: 4, progress: 50, total: 50 })
		];
		expect(pickReading(list, 60).map((p) => [p.entryId, p.unit, p.count, p.minutes])).toEqual([
			[2, 'chapter', 2, 12],
			[3, 'chapter', 3, 60],
			[1, 'page', 40, 60]
		]);
		// "2 h+" is two hours of reading, not four
		expect(pickReading(list, 240).at(-1)?.count).toBe(80);
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('tonight candidates in the database (#134)', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('lists the aired episodes past the progress, and leaves muted and finished works out', async () => {
		const [u] = await db
			.insert(users)
			.values({ email: `tn-${run}@test.vulu`, username: `tn_${run}` })
			.returning({ id: users.id });
		created.users.push(u.id);
		const ids = (
			await db
				.insert(media)
				.values([
					{ type: 'tv', title: `TN show ${run}`, totalUnits: 4, runtimeMinutes: 30 },
					{ type: 'movie', title: `TN movie ${run}`, runtimeMinutes: 90 },
					{ type: 'tv', title: `TN muted ${run}` }
				])
				.returning({ id: media.id })
		).map((r) => r.id);
		created.media.push(...ids);
		const day = 86_400_000;
		await db.insert(episodes).values(
			[1, 2, 3, 4].map((n) => ({
				mediaId: ids[0],
				number: n,
				absoluteNumber: n,
				runtimeMinutes: n === 3 ? 50 : null,
				airDate: new Date(Date.now() + (n === 4 ? day : -day))
			}))
		);
		await db.insert(libraryEntries).values([
			{ userId: u.id, mediaId: ids[0], status: 'in_progress', progress: 1 },
			{ userId: u.id, mediaId: ids[1], status: 'planned' },
			{ userId: u.id, mediaId: ids[2], status: 'in_progress', notInterested: true }
		]);
		const list = await tonightCandidates(db, u.id);
		expect(list.map((x) => [x.mediaId, x.next, x.hasEpisodes])).toEqual([
			[ids[0], [null, 50], true],
			[ids[1], [], false]
		]);
		expect(pickTonight(list, 60).map((p) => [p.mediaId, p.count, p.minutes])).toEqual([
			[ids[0], 1, 30]
		]);
	});
});
