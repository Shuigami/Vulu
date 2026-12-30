import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { libraryEntries, media, users } from './db/schema';
import {
	addToList,
	copyList,
	createList,
	deleteList,
	getList,
	likeList,
	listStarters,
	listsForMedia,
	listsOf,
	moveInList,
	popularLists,
	recentListsFor,
	parseListInput,
	placeInList,
	removeFromList,
	updateList
} from './lists';

const form = (fields: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
};

describe('parseListInput', () => {
	it('trims fields and validates the name', () => {
		expect(parseListInput(form({ name: '  Top  ', public: 'on' }), 'en')).toEqual({
			name: 'Top',
			description: '',
			isPublic: true,
			isRanked: false
		});
		expect(parseListInput(form({ name: '   ' }), 'en')).toBe('Give the list a name.');
		expect(parseListInput(form({ name: 'x'.repeat(81) }), 'fr')).toBe(
			'Le nom fait au plus 80 caractères.'
		);
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('lists in the database', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };

	const user = async (n: string, profileVisibility: 'public' | 'private' = 'public') => {
		const [u] = await db
			.insert(users)
			.values({
				email: `lists-${run}-${n}@test.vulu`,
				username: `l_${run}_${n}`,
				profileVisibility
			})
			.returning({ id: users.id });
		created.users.push(u.id);
		return u.id;
	};

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('keeps order, ignores duplicates and only lets the owner change a list', async () => {
		const owner = await user('owner');
		const other = await user('other');
		const rows = await db
			.insert(media)
			.values([
				{ type: 'movie', title: `A ${run}` },
				{ type: 'book', title: `B ${run}` }
			])
			.returning({ id: media.id });
		created.media.push(...rows.map((r) => r.id));
		const [a, b] = created.media;

		const id = await createList(db, owner, { name: 'Top', description: '', isPublic: false });
		expect(await addToList(db, owner, id, b)).toBe(true);
		expect(await addToList(db, owner, id, a)).toBe(true);
		expect(await addToList(db, owner, id, b)).toBe(true);
		expect(await addToList(db, other, id, a)).toBe(false);

		const list = await getList(db, id, owner);
		expect(list?.items.map((i) => i.mediaId)).toEqual([b, a]);
		expect((await getList(db, id, owner, 'title'))?.items.map((i) => i.mediaId)).toEqual([a, b]);
		expect((await getList(db, id, owner, 'recent'))?.items.map((i) => i.mediaId)).toEqual([a, b]);
		expect(list?.isOwner).toBe(true);
		expect(await listsForMedia(db, owner, a)).toMatchObject([{ id, has: true }]);
		expect(await recentListsFor(db, owner, a)).toMatchObject([{ id, has: true }]);
		expect(await recentListsFor(db, owner, null)).toMatchObject([{ id, has: false }]);

		// Private: hidden from others until made public
		expect(await getList(db, id, other)).toBeNull();
		expect(await listsOf(db, owner, other)).toEqual([]);
		expect(await updateList(db, other, id, { name: 'Hack', description: '', isPublic: true })).toBe(
			false
		);
		await updateList(db, owner, id, {
			name: 'Top 2',
			description: 'Les meilleurs',
			isPublic: true,
			isRanked: true
		});

		// Ranked (#78): moved one rank at a time by the owner, nothing past either end
		expect(await moveInList(db, other, id, a, true)).toBe(false);
		await moveInList(db, owner, id, a, true);
		expect((await getList(db, id, owner))?.items.map((i) => i.mediaId)).toEqual([a, b]);
		await moveInList(db, owner, id, a, true);
		expect((await getList(db, id, owner))?.items.map((i) => i.mediaId)).toEqual([a, b]);
		// Or straight to a rank, kept within the list
		expect(await placeInList(db, other, id, a, 2)).toBe(false);
		await placeInList(db, owner, id, a, 9);
		expect((await getList(db, id, owner))?.items.map((i) => i.mediaId)).toEqual([b, a]);
		await placeInList(db, owner, id, a, 1);
		expect((await getList(db, id, owner))?.items.map((i) => i.mediaId)).toEqual([a, b]);
		await moveInList(db, owner, id, a, false);
		expect(await getList(db, id, other)).toMatchObject({ name: 'Top 2', isOwner: false });
		expect(await listsOf(db, owner, other)).toMatchObject([{ id, count: 2 }]);

		// Copied once public: a private list of the copier's own, same order
		const copy = await copyList(db, other, id);
		expect(await getList(db, copy!, other)).toMatchObject({
			name: 'Top 2',
			description: 'Les meilleurs',
			visibility: 'private',
			isRanked: true,
			isOwner: true,
			items: [{ mediaId: b }, { mediaId: a }]
		});

		// Likes: someone else's visible list only, counted once
		expect(await likeList(db, owner, id, true)).toBe(false);
		expect(await likeList(db, other, id, true)).toBe(true);
		expect(await likeList(db, other, id, true)).toBe(true);
		expect(await getList(db, id, other)).toMatchObject({ likes: 1, liked: true });
		expect((await popularLists(db, 500)).find((l) => l.id === id)).toMatchObject({ likes: 1 });
		await likeList(db, other, id, false);
		expect(await getList(db, id, owner)).toMatchObject({ likes: 0, liked: false });
		expect((await popularLists(db, 500)).some((l) => l.id === id)).toBe(false);

		expect(await removeFromList(db, other, id, a)).toBe(false);
		await removeFromList(db, owner, id, a);
		expect((await getList(db, id, owner))?.items).toHaveLength(1);

		expect(await deleteList(db, other, id)).toBe(false);
		expect(await deleteList(db, owner, id)).toBe(true);
		expect(await getList(db, id, owner)).toBeNull();
	});

	it('offers the best rated and the latest works to start a list, in turn', async () => {
		const owner = await user('starter');
		const add = async (title: string, day: number, over = {}) => {
			const [w] = await db
				.insert(media)
				.values({ type: 'movie', title: `${title} ${run}` })
				.returning({ id: media.id });
			created.media.push(w.id);
			await db.insert(libraryEntries).values({
				userId: owner,
				mediaId: w.id,
				status: 'completed',
				updatedAt: new Date(Date.UTC(2026, 0, day)),
				...over
			});
			return w.id;
		};
		const best = await add('Best', 1, { score: 100 });
		const good = await add('Good', 2, { score: 80 });
		const latest = await add('Latest', 9);
		const before = await add('Before', 8, { status: 'planned' });
		await add('Dropped', 10, { status: 'dropped' });
		expect((await listStarters(db, owner)).map((w) => w.mediaId)).toEqual([
			best,
			latest,
			good,
			before
		]);
		expect(await listStarters(db, owner, 2)).toHaveLength(2);
	});

	it('hides public lists of a private profile', async () => {
		const owner = await user('private', 'private');
		const viewer = await user('viewer');
		const id = await createList(db, owner, { name: 'Pub', description: '', isPublic: true });
		expect(await getList(db, id, viewer)).toBeNull();
		expect(await getList(db, id, owner)).not.toBeNull();
		expect(await copyList(db, viewer, id)).toBeNull();
		expect(await likeList(db, viewer, id, true)).toBe(false);
	});
});
