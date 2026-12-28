import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { mergeBooks } from './book-merge';
import { createDb } from './db';
import {
	activityEvents,
	libraryEntries,
	listItems,
	lists,
	media,
	mediaExternalIds,
	mediaRedirects,
	mediaTitles,
	users
} from './db/schema';
import { addToLibrary, updateEntry } from './library';

const db = createDb(process.env.DATABASE_URL!);
const run = randomUUID().slice(0, 8);
const created = { users: [] as string[], media: [] as number[] };

afterAll(async () => {
	await db.delete(users).where(inArray(users.id, created.users));
	await db.delete(media).where(inArray(media.id, created.media));
	await db.$client.end();
});

async function user() {
	const name = `merge_${run}_${created.users.length}`;
	const [{ id }] = await db
		.insert(users)
		.values({ email: `${name}@test.vulu`, username: name })
		.returning({ id: users.id });
	created.users.push(id);
	return id;
}
async function book(externalId: string, totalUnits: number) {
	const title = `${externalId} ${run}`;
	const [{ id }] = await db
		.insert(media)
		.values({ type: 'book', title, totalUnits })
		.returning({ id: media.id });
	created.media.push(id);
	await db.insert(mediaTitles).values({ mediaId: id, title });
	await db
		.insert(mediaExternalIds)
		.values({ mediaId: id, provider: 'openlibrary', externalId: title, isPrimary: true });
	return id;
}

it('moves entries, journal, lists and titles of a duplicate, and leaves a redirect', async () => {
	const [old, kept] = [await book('orphan', 469), await book('main', 400)];
	const [reader, both] = [await user(), await user()];

	// Only on the duplicate: their place counts against the pages it had
	const entry = await addToLibrary(db, reader, old);
	await updateEntry(db, reader, entry, { progress: 120, score: 80 });
	const [list] = await db
		.insert(lists)
		.values({ userId: reader, name: 'L' })
		.returning({ id: lists.id });
	await db.insert(listItems).values({ listId: list.id, mediaId: old, position: 1 });
	await db
		.update(users)
		.set({ favoriteOrder: [old] })
		.where(eq(users.id, reader));
	// On both: finished on one, only planned with a note on the other
	await updateEntry(db, both, await addToLibrary(db, both, old), { status: 'completed' });
	await updateEntry(db, both, await addToLibrary(db, both, kept), { notes: 'from Ann', score: 60 });

	const ids = ['main', 'orphan'].map((id) => ({
		provider: 'openlibrary' as const,
		externalId: `${id} ${run}`
	}));
	expect(await mergeBooks(db, kept, ids)).toBe(1);
	expect(await mergeBooks(db, kept, ids)).toBe(0);

	const of = async (userId: string) =>
		db.select().from(libraryEntries).where(eq(libraryEntries.userId, userId));
	expect(await of(reader)).toMatchObject([
		{ id: entry, mediaId: kept, progress: 120, totalUnitsOverride: 469, score: 80 }
	]);
	expect(await of(both)).toMatchObject([
		{ mediaId: kept, status: 'completed', notes: 'from Ann', score: 60 }
	]);
	const events = await db
		.select({ mediaId: activityEvents.mediaId })
		.from(activityEvents)
		.where(inArray(activityEvents.userId, [reader, both]));
	expect(events.length).toBeGreaterThan(2);
	expect(new Set(events.map((e) => e.mediaId))).toEqual(new Set([kept]));
	expect(await db.select().from(listItems).where(eq(listItems.listId, list.id))).toMatchObject([
		{ mediaId: kept }
	]);
	const [u] = await db.select().from(users).where(eq(users.id, reader));
	expect(u.favoriteOrder).toEqual([kept]);
	expect(
		await db.select().from(mediaRedirects).where(eq(mediaRedirects.fromId, old))
	).toMatchObject([{ mediaId: kept }]);
	const titles = await db.select().from(mediaTitles).where(eq(mediaTitles.mediaId, kept));
	expect(titles).toHaveLength(2);
});
