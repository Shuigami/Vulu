import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { libraryQuery } from '../library-query';
import { createDb } from './db';
import { libraryEntries, media, users } from './db/schema';
import { countUnrated, listEntries } from './library';
import {
	deleteLibraryView,
	libraryViews,
	readFilters,
	saveLibraryView,
	VIEWS_MAX
} from './library-views';

describe('library filters', () => {
	it('keeps known values only, in one order', () => {
		const query = 'sort=title&status=nope&unrated=&type=book&decade=1995&genre=Drama&page=3';
		expect(libraryQuery(readFilters(new URLSearchParams(query)))).toBe(
			'type=book&unrated=&genre=Drama&sort=title'
		);
		expect(libraryQuery(readFilters(new URLSearchParams('sort=updated')))).toBe('');
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('library views in the database', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };
	const user = async (n: number) => {
		const [u] = await db
			.insert(users)
			.values({ email: `views-${n}-${run}@example.com`, username: `views${n}_${run}` })
			.returning();
		created.users.push(u.id);
		return u.id;
	};

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('saves, replaces by name, deletes, and stops at the limit', async () => {
		const id = await user(1);
		expect(await saveLibraryView(db, id, ' Books  to read ', 'status=planned&type=book')).toBe(
			true
		);
		expect(await saveLibraryView(db, id, 'Everything', '')).toBe(false);
		expect(await saveLibraryView(db, id, ' ', 'type=book')).toBe(false);
		expect(await saveLibraryView(db, id, 'books to READ', 'type=manga')).toBe(true);
		expect(await libraryViews(db, id)).toEqual([{ name: 'books to READ', query: 'type=manga' }]);
		for (let i = 1; i < VIEWS_MAX; i++) await saveLibraryView(db, id, `v${i}`, 'fav=');
		expect(await saveLibraryView(db, id, 'one more', 'fav=')).toBe(false);
		await deleteLibraryView(db, id, 'books to READ');
		expect(await libraryViews(db, id)).toHaveLength(VIEWS_MAX - 1);
	});

	it('lists finished works without a score', async () => {
		const id = await user(2);
		const works = await db
			.insert(media)
			.values(['a', 'b', 'c'].map((t) => ({ type: 'movie' as const, title: `${t} ${run}` })))
			.returning();
		created.media.push(...works.map((w) => w.id));
		await db.insert(libraryEntries).values([
			{ userId: id, mediaId: works[0].id, status: 'completed' },
			{ userId: id, mediaId: works[1].id, status: 'completed', score: 80 },
			{ userId: id, mediaId: works[2].id, status: 'planned' }
		]);
		const rows = await listEntries(db, id, { unrated: true });
		expect(rows.map((r) => r.mediaId)).toEqual([works[0].id]);
		expect(await countUnrated(db, id)).toBe(1);
		expect(await countUnrated(db, id, 'book')).toBe(0);
	});
});
