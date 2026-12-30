import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { activityEvents, libraryEntries, media, mediaExternalIds, users } from './db/schema';
import { updateEntry } from './library';
import { dismissWork } from './suggestions';
import {
	dismissedMediaIds,
	interleave,
	libraryMediaIds,
	nextClassic,
	quickAdd,
	quickRate,
	quickUndo,
	type QuickCard
} from './quickstart';

const card = (key: string, mediaId: number | null = null): QuickCard => ({
	key,
	mediaId,
	provider: mediaId === null ? 'tmdb' : null,
	externalId: mediaId === null ? key : null,
	type: 'movie',
	title: key,
	posterUrl: null,
	year: null
});

describe('interleave', () => {
	it('alternates sources, drops duplicates and known works, and stops at the limit', () => {
		const a = [card('a1'), card('a2', 7), card('a3')];
		const b = [card('b1', 8), card('a1'), card('b3', 7)];
		expect(interleave([a, b], new Set([8])).map((c) => c.key)).toEqual(['a1', 'a2', 'a3']);
		expect(interleave([a, b], new Set(), 2).map((c) => c.key)).toEqual(['a1', 'b1']);
	});
});

describe('nextClassic', () => {
	const results = (type: string, ...ids: string[]) =>
		ids.map((externalId) => ({ provider: 'tmdb', externalId, type }));
	const lists = [results('movie', 'm1', 'm2'), results('tv', 't1')] as Parameters<
		typeof nextClassic
	>[0];

	it('goes down the lists together, past the works already in the catalogue', () => {
		const known = new Map([['tmdb:m1', 1]]);
		expect(nextClassic(lists, known, 0)).toMatchObject({ work: { externalId: 't1' }, at: 1 });
		expect(nextClassic(lists, known, 2)).toMatchObject({ work: { externalId: 'm2' }, at: 2 });
		expect(nextClassic(lists, known, 3)).toBeNull();
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('quick start in the database (#130)', () => {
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

	it('knows the works set aside with "Not for me"', async () => {
		const [u] = await db
			.insert(users)
			.values({ email: `qsd-${run}@test.vulu`, username: `qsd_${run}` })
			.returning({ id: users.id });
		created.users.push(u.id);
		const [m] = await db
			.insert(media)
			.values({ type: 'movie', title: `QS aside ${run}` })
			.returning({ id: media.id });
		created.media.push(m.id);
		await db
			.insert(mediaExternalIds)
			.values({ mediaId: m.id, provider: 'tmdb', externalId: `qsd-${run}`, isPrimary: true });
		expect(await dismissedMediaIds(db, u.id)).toEqual([]);
		await dismissWork(db, u.id, { mediaId: m.id }, true);
		expect(await dismissedMediaIds(db, u.id)).toEqual([m.id]);
	});

	it('adds seen works as completed imports and wanted ones as planned, never twice', async () => {
		const [u] = await db
			.insert(users)
			.values({ email: `qs-${run}@test.vulu`, username: `qs_${run}` })
			.returning({ id: users.id });
		created.users.push(u.id);
		const ids = [];
		for (const n of [1, 2])
			ids.push(
				(
					await db
						.insert(media)
						.values({ type: 'tv', title: `QS ${n} ${run}`, totalUnits: 10 })
						.returning({ id: media.id })
				)[0].id
			);
		created.media.push(...ids);

		expect(await quickAdd(db, u.id, ids[0], 'seen', 80)).toBe(true);
		expect(await quickAdd(db, u.id, ids[1], 'want')).toBe(true);
		expect(await quickAdd(db, u.id, ids[1], 'seen')).toBe(false);
		expect(await quickRate(db, u.id, ids[0], null)).toBe(true);
		expect(await quickRate(db, u.id, ids[0], 90)).toBe(true);

		const entries = await db
			.select({
				mediaId: libraryEntries.mediaId,
				status: libraryEntries.status,
				score: libraryEntries.score,
				progress: libraryEntries.progress,
				completedOn: libraryEntries.completedOn
			})
			.from(libraryEntries)
			.where(eq(libraryEntries.userId, u.id));
		expect(entries).toEqual(
			expect.arrayContaining([
				{ mediaId: ids[0], status: 'completed', score: 90, progress: 10, completedOn: null },
				{ mediaId: ids[1], status: 'planned', score: null, progress: 0, completedOn: null }
			])
		);
		const events = await db
			.select({ source: activityEvents.source })
			.from(activityEvents)
			.where(eq(activityEvents.userId, u.id));
		expect(events.length).toBeGreaterThan(0);
		expect(events.every((e) => e.source === 'import')).toBe(true);
		expect(await libraryMediaIds(db, u.id)).toEqual(new Set(ids));

		// Taken back: the entry goes with what it logged
		expect(await quickUndo(db, u.id, ids[0])).toBe(true);
		expect(await libraryMediaIds(db, u.id)).toEqual(new Set([ids[1]]));
		const left = await db
			.select({ id: activityEvents.id })
			.from(activityEvents)
			.where(and(eq(activityEvents.userId, u.id), eq(activityEvents.mediaId, ids[0])));
		expect(left).toEqual([]);
		// Never an entry the member did something with, nor one from another day
		const [entry] = await db
			.select({ id: libraryEntries.id })
			.from(libraryEntries)
			.where(and(eq(libraryEntries.userId, u.id), eq(libraryEntries.mediaId, ids[1])));
		await updateEntry(db, u.id, entry.id, { progress: 2 });
		expect(await quickUndo(db, u.id, ids[1])).toBe(false);
		await quickAdd(db, u.id, ids[0], 'want');
		await db
			.update(libraryEntries)
			.set({ createdAt: new Date(Date.now() - 2 * 86_400_000) })
			.where(and(eq(libraryEntries.userId, u.id), eq(libraryEntries.mediaId, ids[0])));
		expect(await quickUndo(db, u.id, ids[0])).toBe(false);
	});
});
