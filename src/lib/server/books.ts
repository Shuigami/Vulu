// Books, the reader's own way: tracked by page or by chapter (#167), and the edition read (#168).
// Both live on the entry, so another reader of the same work is never affected; changes go
// through `updateEntry` (its rules), the progress carried pro rata to the new total.
import { and, count, desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { entryTotal, rescale, type BookUnit } from '../labels';
import type { Db } from './db';
import { entryCovers, libraryEntries, media, mediaExternalIds, users } from './db/schema';
import { QUEUES, requestJob, type EditionsOutput } from './jobs';
import { updateEntry, type EntryPatch } from './library';
import { imageType } from './profile';
import type { BookEdition } from './providers/types';
import { visibleTo } from './social';

/** The catalogue's page count of one of the user's books; null when the entry is not a book of theirs. */
async function bookPages(db: Db, userId: string, entryId: number) {
	const [row] = await db
		.select({ pages: media.totalUnits })
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(eq(libraryEntries.id, entryId), eq(libraryEntries.userId, userId), eq(media.type, 'book'))
		);
	return row ?? null;
}

/**
 * Tracks one book by pages or by chapters (#167). `chapters`: the count when known. The progress
 * is carried pro rata when both totals are known, otherwise it starts over at 0 (the page asks
 * first); nothing is logged and the status stays.
 */
export async function setBookUnit(
	db: Db,
	userId: string,
	entryId: number,
	unit: BookUnit,
	chapters: number | null
) {
	const book = await bookPages(db, userId, entryId);
	if (!book) return false;
	const ok = await updateEntry(db, userId, entryId, (cur): EntryPatch => {
		if ((cur.bookUnit ?? 'pages') === unit) return {};
		// Back to pages: the edition's count, else the catalogue's
		const totalUnitsOverride = unit === 'chapters' ? chapters : (cur.edition?.pages ?? null);
		const from = entryTotal(cur, book.pages);
		const to = entryTotal({ bookUnit: unit, totalUnitsOverride }, book.pages);
		return {
			bookUnit: unit,
			totalUnitsOverride,
			progress: rescale(cur.progress, from, to),
			rescaled: true
		};
	});
	return ok === true;
}

/**
 * The edition read (#168), or none (the work's cover, title and page count). By page, its page
 * count becomes the entry's total, the progress carried pro rata; an edition without one keeps
 * the reader's count. By chapter, only the cover and title change.
 */
export async function setEdition(
	db: Db,
	userId: string,
	entryId: number,
	edition: BookEdition | null
) {
	const book = await bookPages(db, userId, entryId);
	if (!book) return false;
	const ok = await updateEntry(db, userId, entryId, (cur): EntryPatch => {
		if (cur.bookUnit === 'chapters') return { edition };
		const totalUnitsOverride = edition ? (edition.pages ?? cur.totalUnitsOverride) : null;
		const from = entryTotal(cur, book.pages);
		const to = entryTotal({ totalUnitsOverride }, book.pages);
		return {
			edition,
			totalUnitsOverride,
			...(from !== to && { progress: from && to ? rescale(cur.progress, from, to) : cur.progress }),
			rescaled: true
		};
	});
	return ok === true;
}

/**
 * A chapter count to suggest for a book (#167): the one most readers entered (not one reader's,
 * so a mistake does not spread), else the table of contents of the reader's edition.
 */
export async function chapterSuggestion(
	db: Db,
	mediaId: number,
	edition: BookEdition | null
): Promise<{ chapters: number; from: 'members' | 'edition' } | null> {
	const [common] = await db
		.select({ chapters: libraryEntries.totalUnitsOverride, n: count() })
		.from(libraryEntries)
		.where(
			and(
				eq(libraryEntries.mediaId, mediaId),
				eq(libraryEntries.bookUnit, 'chapters'),
				isNotNull(libraryEntries.totalUnitsOverride),
				gt(libraryEntries.totalUnitsOverride, 0)
			)
		)
		.groupBy(libraryEntries.totalUnitsOverride)
		.orderBy(desc(count()), sql`${libraryEntries.totalUnitsOverride}`)
		.limit(1);
	if (common?.chapters) return { chapters: common.chapters, from: 'members' };
	return edition?.chapters ? { chapters: edition.chapters, from: 'edition' } : null;
}

/** The Open Library work id of a book of the catalogue. */
export async function openLibraryWork(db: Db, mediaId: number) {
	const [row] = await db
		.select({ id: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.innerJoin(media, eq(media.id, mediaExternalIds.mediaId))
		.where(
			and(
				eq(mediaExternalIds.mediaId, mediaId),
				eq(mediaExternalIds.provider, 'openlibrary'),
				eq(media.type, 'book')
			)
		)
		.limit(1);
	return row?.id ?? null;
}

/** A book's editions (#168), through the worker (cached a day); null when it has none to offer. */
export async function bookEditions(db: Db, boss: PgBoss, mediaId: number) {
	const workId = await openLibraryWork(db, mediaId);
	if (!workId) return null;
	const { editions } = await requestJob<EditionsOutput>(boss, QUEUES.editions, { workId }, 15000);
	return editions;
}

/** Languages first in the reader's own: ISO 639-2 codes per interface language. */
export const EDITION_LANGUAGE = { en: 'eng', fr: 'fre' } as const;

/** The browser sends a 400x600 JPEG of a few dozen KB; anything bigger is refused. */
export const COVER_MAX_BYTES = 400_000;

/**
 * The reader's own photo of their copy, shown instead of any other cover (`entryPosterSql`).
 * Stored like avatars; `cover_url` carries a version, so caches refresh on a new photo.
 */
export async function saveCover(db: Db, userId: string, entryId: number, bytes: Uint8Array) {
	const contentType = imageType(bytes);
	if (!contentType) return 'invalid' as const;
	if (bytes.length > COVER_MAX_BYTES) return 'too_large' as const;
	if (!(await bookPages(db, userId, entryId))) return 'not_found' as const;
	const data = Buffer.from(bytes);
	await db
		.insert(entryCovers)
		.values({ entryId, contentType, data })
		.onConflictDoUpdate({
			target: entryCovers.entryId,
			set: { contentType, data, updatedAt: new Date() }
		});
	const coverUrl = `/covers/${entryId}?v=${Date.now()}`;
	return (await updateEntry(db, userId, entryId, { coverUrl })) === true
		? ('saved' as const)
		: ('not_found' as const);
}

export async function removeCover(db: Db, userId: string, entryId: number) {
	if ((await updateEntry(db, userId, entryId, { coverUrl: null })) !== true) return false;
	await db.delete(entryCovers).where(eq(entryCovers.entryId, entryId));
	return true;
}

/** A reader's photo, for whoever may see their entry (`visibleTo`). */
export async function getCover(db: Db, entryId: number, viewerId: string) {
	const [row] = await db
		.select({ contentType: entryCovers.contentType, data: entryCovers.data })
		.from(entryCovers)
		.innerJoin(libraryEntries, eq(libraryEntries.id, entryCovers.entryId))
		.innerJoin(users, eq(users.id, libraryEntries.userId))
		.where(and(eq(entryCovers.entryId, entryId), visibleTo(viewerId)));
	return row ?? null;
}
