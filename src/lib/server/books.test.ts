import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { rescale } from '../labels';
import {
	chapterSuggestion,
	getCover,
	markBook,
	parseChapters,
	parsePlaceUndo,
	removeCover,
	saveCover,
	setBookUnit,
	setChapters,
	setEdition,
	undoPlace
} from './books';
import { createDb } from './db';
import { activityEvents, libraryEntries, media, users } from './db/schema';
import { addToLibrary, listEntries, rewindable, setBookPlace, updateEntry } from './library';
import type { BookEdition } from './providers/types';

const db = createDb(process.env.DATABASE_URL!);
const run = randomUUID().slice(0, 8);
const created = { users: [] as string[], media: [] as number[] };

async function fixture(bookUnit: 'pages' | 'chapters' = 'pages', pages: number | null = 320) {
	const [user] = await db
		.insert(users)
		.values({
			email: `books-${run}-${created.users.length}@test.vulu`,
			username: `books_${run}_${created.users.length}`,
			bookUnit
		})
		.returning({ id: users.id });
	const [m] = await db
		.insert(media)
		.values({ type: 'book', title: `Book ${run}`, totalUnits: pages })
		.returning({ id: media.id });
	created.users.push(user.id);
	created.media.push(m.id);
	return { userId: user.id, mediaId: m.id };
}
const entry = async (userId: string) =>
	(await db.select().from(libraryEntries).where(eq(libraryEntries.userId, userId)))[0];
const kinds = async (userId: string) =>
	(
		await db
			.select({ kind: activityEvents.kind, amount: activityEvents.amount })
			.from(activityEvents)
			.where(eq(activityEvents.userId, userId))
			.orderBy(activityEvents.id)
	).map((e) => `${e.kind}${e.amount ? ` ${e.amount}` : ''}`);
const edition = (over: Partial<BookEdition> = {}): BookEdition => ({
	key: 'OL1M',
	title: 'The Last Wish',
	publisher: 'Orbit',
	date: '2017',
	year: 2017,
	languages: ['eng'],
	pages: 352,
	cover: 'https://covers.openlibrary.org/b/id/1-L.jpg',
	isbn: '9780316438964',
	format: 'paperback',
	chapters: null,
	...over
});

afterAll(async () => {
	await db.delete(users).where(inArray(users.id, created.users));
	await db.delete(media).where(inArray(media.id, created.media));
	await db.$client.end();
});

describe('rescale', () => {
	it('carries progress pro rata, rounded down, the end staying the end', () => {
		expect(rescale(160, 320, 13)).toBe(6);
		expect(rescale(160, 320, 352)).toBe(176);
		expect(rescale(320, 320, 13)).toBe(13);
		expect(rescale(5, null, 300)).toBe(0);
		expect(rescale(5, 13, null)).toBe(0);
	});
});

describe('books by chapter (#167)', () => {
	it("takes the member's unit at add time, then keeps it", async () => {
		const { userId, mediaId } = await fixture('chapters');
		const id = await addToLibrary(db, userId, mediaId);
		expect(await entry(userId)).toMatchObject({ bookUnit: 'chapters' });
		await db.update(users).set({ bookUnit: 'pages' }).where(eq(users.id, userId));
		await updateEntry(db, userId, id, { progress: 3 });
		expect(await entry(userId)).toMatchObject({ bookUnit: 'chapters', progress: 3 });
	});

	it('counts chapters without a total, completes at the reader’s count, logs chapters', async () => {
		const { userId, mediaId } = await fixture('chapters');
		const id = await addToLibrary(db, userId, mediaId);
		// The catalogue's 320 pages are no chapter count: no cap, no completion
		await updateEntry(db, userId, id, { progress: 400 });
		expect(await entry(userId)).toMatchObject({ status: 'in_progress', progress: 400 });
		await updateEntry(db, userId, id, { totalUnitsOverride: 13, progress: 12 });
		await updateEntry(db, userId, id, { progress: 13 });
		expect(await entry(userId)).toMatchObject({ status: 'completed', progress: 13 });
		const [listed] = await listEntries(db, userId);
		expect(listed).toMatchObject({ bookUnit: 'chapters', totalUnits: 13 });
		expect(await kinds(userId)).toEqual(['chapter 400', 'started', 'chapter 1', 'completed']);
	});

	it('switches a book mid-read, its progress carried, nothing logged', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, id, { progress: 160 });
		const before = await kinds(userId);

		expect(await setBookUnit(db, userId, id, 'chapters', 13)).toBe(true);
		expect(await entry(userId)).toMatchObject({
			bookUnit: 'chapters',
			totalUnitsOverride: 13,
			progress: 6,
			status: 'in_progress'
		});
		// Back to pages: the catalogue's count again
		expect(await setBookUnit(db, userId, id, 'pages', null)).toBe(true);
		expect(await entry(userId)).toMatchObject({
			bookUnit: 'pages',
			totalUnitsOverride: null,
			// The page they were at, not one worked out from the chapter
			progress: 160,
			progressSecondary: 6
		});
		await setBookUnit(db, userId, id, 'chapters', null);
		expect(await entry(userId)).toMatchObject({ progress: 6, status: 'in_progress' });
		expect(await kinds(userId)).toEqual(before);

		const other = await fixture();
		expect(await setBookUnit(db, other.userId, id, 'pages', null)).toBe(false);
	});

	it('takes a page or a chapter, each kept, whatever the book is counted in', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		// The first marker given picks the unit; no count is asked
		await setBookPlace(db, userId, id, 'chapters', 4);
		expect(await entry(userId)).toMatchObject({
			bookUnit: 'chapters',
			progress: 4,
			status: 'in_progress'
		});
		await setBookPlace(db, userId, id, 'pages', 120);
		expect(await entry(userId)).toMatchObject({ progress: 4, progressSecondary: 120 });
		expect(await kinds(userId)).toEqual(['chapter 4', 'started', 'pages 120']);
		// The page is not what the latest row can be taken back to
		expect(await rewindable(db, userId, mediaId)).toBeNull();
		// The last page ends the book
		await setBookPlace(db, userId, id, 'pages', 320);
		expect(await entry(userId)).toMatchObject({ status: 'completed' });
	});

	it('moves both markers when the table of contents places the chapters', async () => {
		const { userId, mediaId } = await fixture();
		const toc = [0, 0.25, 0.5, 0.75].map((at, i) => ({ title: `Ch ${i + 1}`, at }));
		await db
			.update(media)
			.set({ extra: { toc: { en: toc } } })
			.where(eq(media.id, mediaId));
		const id = await addToLibrary(db, userId, mediaId);
		await setBookPlace(db, userId, id, 'pages', 170);
		expect(await entry(userId)).toMatchObject({ progress: 170, progressSecondary: 2 });
		await setBookPlace(db, userId, id, 'chapters', 3);
		expect(await entry(userId)).toMatchObject({
			bookUnit: 'pages',
			progress: 240,
			progressSecondary: 3
		});
		// By chapter, its length is the count; a chapter past it means another edition
		await setBookUnit(db, userId, id, 'chapters', null);
		expect((await listEntries(db, userId))[0]).toMatchObject({ progress: 3, totalUnits: 4 });
		await setBookPlace(db, userId, id, 'chapters', 6);
		expect((await listEntries(db, userId))[0]).toMatchObject({
			progress: 6,
			totalUnits: null,
			status: 'in_progress'
		});
	});

	it('takes the end of a chapter from the reader, and follows it', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await markBook(db, userId, id, 'end', 1, 30);
		await markBook(db, userId, id, 'end', 2, 60);
		expect(await entry(userId)).toMatchObject({
			status: 'in_progress',
			progress: 60,
			progressSecondary: 2,
			chapterMarks: [
				{ n: 1, end: 30 },
				{ n: 2, end: 60 }
			]
		});
		// The chapter follows the page across the marks
		await setBookPlace(db, userId, id, 'pages', 40);
		expect(await entry(userId)).toMatchObject({ progress: 40, progressSecondary: 1 });
		// Corrections log nothing
		const before = await kinds(userId);
		await markBook(db, userId, id, 'number', 7, 40);
		expect(await entry(userId)).toMatchObject({
			progress: 40,
			progressSecondary: 6,
			chapterMarks: [
				{ n: 6, end: 30 },
				{ n: 7, end: 60 }
			]
		});
		await markBook(db, userId, id, 'remove', 6, 40);
		expect(await entry(userId)).toMatchObject({ chapterMarks: [{ n: 6, end: 60 }] });
		expect(await kinds(userId)).toEqual(before);
		// Another edition: the same places in it
		await setEdition(db, userId, id, edition({ pages: 640 }));
		expect(await entry(userId)).toMatchObject({ chapterMarks: [{ n: 6, end: 120 }] });

		const other = await fixture();
		expect(await markBook(db, other.userId, id, 'end', 1, 30)).toBeNull();
	});

	it('takes a change of page back, with what it logged', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await setBookPlace(db, userId, id, 'pages', 100);
		const before = [await entry(userId), await kinds(userId)] as const;
		const end = await setBookPlace(db, userId, id, 'pages', 320);
		expect(await entry(userId)).toMatchObject({ status: 'completed' });
		// As the browser sends it back
		const undo = parsePlaceUndo(JSON.parse(JSON.stringify(end!.undo)))!;
		const other = await fixture();
		expect(await undoPlace(db, other.userId, id, undo)).toBe(false);
		expect(await undoPlace(db, userId, id, undo)).toBe(true);
		expect({ ...(await entry(userId)), updatedAt: null }).toEqual({
			...before[0],
			updatedAt: null
		});
		expect(await kinds(userId)).toEqual(before[1]);

		expect(parsePlaceUndo(null)).toBeNull();
		expect(parsePlaceUndo({ ...undo, events: ['1'] })).toBeNull();
		expect(parsePlaceUndo({ ...undo, state: { ...undo.state, status: 'x' } })).toBeNull();
		const marks = [
			{ n: 2, end: 30 },
			{ n: 1, end: 60 }
		];
		expect(parsePlaceUndo({ ...undo, state: { ...undo.state, chapterMarks: marks } })).toBeNull();
	});

	it("keeps the chapters of the reader's EPUB on their entry", async () => {
		const { userId, mediaId } = await fixture('chapters');
		const id = await addToLibrary(db, userId, mediaId);
		await setBookPlace(db, userId, id, 'chapters', 1);
		const posted = [
			{ title: ' One ', at: 0 },
			{ title: 'Two', at: 0.5 }
		];
		expect(await setChapters(db, userId, id, parseChapters(posted))).toBe(true);
		expect(await entry(userId)).toMatchObject({
			toc: [
				{ title: 'One', at: 0 },
				{ title: 'Two', at: 0.5 }
			],
			progress: 1,
			progressSecondary: 160
		});
		expect((await listEntries(db, userId))[0]).toMatchObject({ totalUnits: 2 });
		await setChapters(db, userId, id, null);
		expect((await listEntries(db, userId))[0]).toMatchObject({ totalUnits: null });
		expect(parseChapters([{ title: 1 }, { title: 'b' }])).toBeNull();
		expect(parseChapters('x')).toBeNull();
		// Out of order: names only
		expect(
			parseChapters([
				{ title: 'a', at: 0.5 },
				{ title: 'b', at: 0.2 }
			])
		).toEqual([
			{ title: 'a', at: null },
			{ title: 'b', at: null }
		]);
	});

	it('suggests the count most readers entered, else the edition’s contents', async () => {
		const { mediaId } = await fixture();
		expect(await chapterSuggestion(db, mediaId, null)).toBeNull();
		expect(await chapterSuggestion(db, mediaId, edition({ chapters: 7 }))).toEqual({
			chapters: 7,
			from: 'edition'
		});
		for (const n of [13, 13, 14]) {
			const reader = await fixture('chapters');
			const id = await addToLibrary(db, reader.userId, mediaId);
			await updateEntry(db, reader.userId, id, { totalUnitsOverride: n });
		}
		expect(await chapterSuggestion(db, mediaId, edition({ chapters: 7 }))).toEqual({
			chapters: 13,
			from: 'members'
		});
	});
});

describe('the edition read (#168)', () => {
	it('takes its page count and cover, the progress carried, nothing logged', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, id, { progress: 160 });
		const before = await kinds(userId);

		expect(await setEdition(db, userId, id, edition())).toBe(true);
		expect(await entry(userId)).toMatchObject({ totalUnitsOverride: 352, progress: 176 });
		const [listed] = await listEntries(db, userId);
		expect(listed).toMatchObject({
			title: 'The Last Wish',
			posterUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg',
			totalUnits: 352
		});

		// Without a page count: the reader's count stays
		await setEdition(db, userId, id, edition({ key: 'OL2M', pages: null }));
		expect(await entry(userId)).toMatchObject({ totalUnitsOverride: 352, progress: 176 });
		// Any edition: the work again
		await setEdition(db, userId, id, null);
		expect(await entry(userId)).toMatchObject({
			edition: null,
			totalUnitsOverride: null,
			progress: 160
		});
		expect(await kinds(userId)).toEqual(before);
	});

	it('by chapter, only changes the cover and title', async () => {
		const { userId, mediaId } = await fixture('chapters');
		const id = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, id, { totalUnitsOverride: 13, progress: 4 });
		await setEdition(db, userId, id, edition());
		expect(await entry(userId)).toMatchObject({
			totalUnitsOverride: 13,
			progress: 4,
			edition: { key: 'OL1M' }
		});
	});
});

describe("the reader's own photo", () => {
	// The first bytes of a JPEG are enough for the type check
	const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

	it('replaces the edition cover for its reader, and only those who may see the entry get it', async () => {
		const { userId, mediaId } = await fixture();
		const entryId = await addToLibrary(db, userId, mediaId);
		await setEdition(db, userId, entryId, edition());
		expect(await saveCover(db, userId, entryId, new Uint8Array([1, 2, 3]))).toBe('invalid');
		expect(await saveCover(db, userId, entryId, jpeg)).toBe('saved');
		const { coverUrl } = await entry(userId);
		expect(coverUrl).toMatch(new RegExp(`^/covers/${entryId}\\?v=\\d+$`));
		const [listed] = await listEntries(db, userId);
		expect(listed.posterUrl).toBe(coverUrl);

		// Another member sees it on a public profile, not once the entry is private
		const { userId: other } = await fixture();
		expect((await getCover(db, entryId, other))?.contentType).toBe('image/jpeg');
		await updateEntry(db, userId, entryId, { isPrivate: true });
		expect(await getCover(db, entryId, other)).toBeNull();
		expect(await getCover(db, entryId, userId)).not.toBeNull();

		// Removed: the edition's cover is back
		expect(await removeCover(db, userId, entryId)).toBe(true);
		expect(await getCover(db, entryId, userId)).toBeNull();
		expect((await listEntries(db, userId))[0].posterUrl).toBe(edition().cover);
	});

	it("is refused on someone else's entry and on other works than books", async () => {
		const { userId, mediaId } = await fixture();
		const entryId = await addToLibrary(db, userId, mediaId);
		const { userId: other } = await fixture();
		expect(await saveCover(db, other, entryId, jpeg)).toBe('not_found');
		const [film] = await db
			.insert(media)
			.values({ type: 'movie', title: `Film ${run}` })
			.returning({ id: media.id });
		created.media.push(film.id);
		const filmEntry = await addToLibrary(db, userId, film.id);
		expect(await saveCover(db, userId, filmEntry, jpeg)).toBe('not_found');
	});
});
