import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { libraryEntries, media, users } from './db/schema';
import { parseOfflineActions, replayOffline } from './offline';

describe('parseOfflineActions', () => {
	it('keeps valid actions and refuses anything else', () => {
		const ok = [
			{ key: 'abcdefgh-1', entryId: 3, kind: 'increment' },
			{ key: 'abcdefgh-2', entryId: 3, kind: 'status', status: 'completed', extra: 1 },
			{ key: 'abcdefgh-3', entryId: 3, kind: 'progress', progress: 42 }
		];
		expect(parseOfflineActions(ok)).toEqual([
			{ key: 'abcdefgh-1', entryId: 3, kind: 'increment' },
			{ key: 'abcdefgh-2', entryId: 3, kind: 'status', status: 'completed' },
			{ key: 'abcdefgh-3', entryId: 3, kind: 'progress', progress: 42 }
		]);
		expect(parseOfflineActions({})).toBeNull();
		expect(
			parseOfflineActions([{ key: 'abcdefgh', entryId: 1, kind: 'progress', progress: -1 }])
		).toBeNull();
		expect(parseOfflineActions([{ key: 'short', entryId: 3, kind: 'increment' }])).toBeNull();
		expect(parseOfflineActions([{ key: 'abcdefgh', entryId: 0, kind: 'increment' }])).toBeNull();
		expect(
			parseOfflineActions([{ key: 'abcdefgh', entryId: 1, kind: 'status', status: 'gone' }])
		).toBeNull();
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('offline replay in the database (#133)', () => {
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

	it('applies each queued action once, even when the queue is sent twice at the same time', async () => {
		const [u] = await db
			.insert(users)
			.values({ email: `off-${run}@test.vulu`, username: `off_${run}` })
			.returning({ id: users.id });
		created.users.push(u.id);
		const [m] = await db
			.insert(media)
			.values({ type: 'tv', title: `Offline ${run}`, totalUnits: 10 })
			.returning({ id: media.id });
		created.media.push(m.id);
		const [e] = await db
			.insert(libraryEntries)
			.values({ userId: u.id, mediaId: m.id, status: 'in_progress', progress: 4 })
			.returning({ id: libraryEntries.id });

		const queue = parseOfflineActions([
			{ key: `${run}-a`, entryId: e.id, kind: 'increment' },
			{ key: `${run}-b`, entryId: e.id, kind: 'increment' },
			{ key: `${run}-c`, entryId: 999_999_999, kind: 'increment' }
		])!;
		const [first, second] = await Promise.all([
			replayOffline(db, u.id, queue),
			replayOffline(db, u.id, queue)
		]);
		const both = [first[`${run}-a`], second[`${run}-a`]].sort();
		expect(both).toEqual(['applied', 'duplicate']);
		expect(first[`${run}-c`]).toBe('refused');
		const [row] = await db
			.select({ progress: libraryEntries.progress })
			.from(libraryEntries)
			.where(eq(libraryEntries.id, e.id));
		expect(row.progress).toBe(6);
		expect(await replayOffline(db, u.id, queue)).toEqual({
			[`${run}-a`]: 'duplicate',
			[`${run}-b`]: 'duplicate',
			[`${run}-c`]: 'refused'
		});
	});
});
