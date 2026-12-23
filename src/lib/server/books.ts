// Books, the reader's own way: tracked by page or by chapter (#167), and the edition read (#168).
// Both live on the entry, so another reader of the same work is never affected; changes go
// through `updateEntry` (its rules), the progress carried pro rata to the new total.
import { and, count, desc, eq, gt, isNotNull, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { chapterAt, chaptersOf, pageAfter, type Chapter, type Toc } from '../book-progress';
import { entryTotal, rescale, type BookUnit } from '../labels';
import type { Db } from './db';
import { entryCovers, libraryEntries, media, users } from './db/schema';
import { QUEUES, requestJob, type EditionsJob, type EditionsOutput } from './jobs';
import { updateEntry, type EntryPatch } from './library';
import { imageType } from './profile';
import type { BookEdition } from './providers/types';
import { visibleTo } from './social';

/** The catalogue's side of one of the user's books; null when the entry is not a book of theirs. */
async function bookOf(db: Db, userId: string, entryId: number) {
	const [row] = await db
		.select({
			pages: media.totalUnits,
			toc: sql<Toc | null>`${media.extra} -> 'toc'`
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(eq(libraryEntries.id, entryId), eq(libraryEntries.userId, userId), eq(media.type, 'book'))
		);
	return row ?? null;
}

/**
 * Tracks one book by pages or by chapters (#167). `chapters`: the count when the reader gave one.
 * The markers swap: the page and the chapter last given stay. One never given is worked out from
 * the table of contents, else pro rata when both totals are known, else 0; nothing is logged and
 * the status stays.
 */
export async function setBookUnit(
	db: Db,
	userId: string,
	entryId: number,
	unit: BookUnit,
	chapters: number | null
) {
	const book = await bookOf(db, userId, entryId);
	if (!book) return false;
	const ok = await updateEntry(db, userId, entryId, (cur): EntryPatch => {
		if ((cur.bookUnit ?? 'pages') === unit) return {};
		// Back to pages: the edition's count, else the catalogue's
		const totalUnitsOverride = unit === 'chapters' ? chapters : (cur.edition?.pages ?? null);
		const toc = chaptersOf(cur.toc, book.toc);
		const from = entryTotal(cur, book.pages, toc?.length);
		const to = entryTotal({ bookUnit: unit, totalUnitsOverride }, book.pages, toc?.length);
		const placed =
			unit === 'chapters' ? chapterAt(cur.progress, from, toc) : pageAfter(cur.progress, to, toc);
		return {
			bookUnit: unit,
			totalUnitsOverride,
			progress: cur.progressSecondary || (placed ?? rescale(cur.progress, from, to)),
			progressSecondary: cur.progress,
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
	const book = await bookOf(db, userId, entryId);
	if (!book) return false;
	const ok = await updateEntry(db, userId, entryId, (cur): EntryPatch => {
		if (cur.bookUnit === 'chapters') {
			const [from, to] = [cur.edition?.pages ?? book.pages, edition?.pages ?? book.pages];
			const page = from && to ? rescale(cur.progressSecondary, from, to) : cur.progressSecondary;
			return { edition, progressSecondary: page, rescaled: true };
		}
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

/** At most this many chapters are kept from an EPUB, their titles cut at `CHAPTER_TITLE_MAX`. */
export const CHAPTERS_MAX = 500;
const CHAPTER_TITLE_MAX = 200;

/** The chapters posted by the browser from the reader's EPUB; null when they make no sense. */
export function parseChapters(raw: unknown): Chapter[] | null {
	if (!Array.isArray(raw) || raw.length < 2 || raw.length > CHAPTERS_MAX) return null;
	const out: Chapter[] = [];
	for (const c of raw as { title?: unknown; at?: unknown }[]) {
		if (typeof c?.title !== 'string') return null;
		const at = typeof c.at === 'number' && c.at >= 0 && c.at < 1 ? c.at : null;
		out.push({ title: c.title.trim().slice(0, CHAPTER_TITLE_MAX), at });
	}
	const ordered = out.every((c, i) => c.at !== null && (!i || c.at >= out[i - 1].at!));
	return ordered ? out : out.map((c) => ({ ...c, at: null }));
}

/**
 * The chapters of the reader's own EPUB, kept on their entry only; null goes back to the work's.
 * The unit's count follows; the marker of the other unit is worked out once.
 */
export async function setChapters(db: Db, userId: string, entryId: number, toc: Chapter[] | null) {
	const book = await bookOf(db, userId, entryId);
	if (!book) return false;
	const ok = await updateEntry(db, userId, entryId, (cur): EntryPatch => {
		const chapters = chaptersOf(toc, book.toc);
		const byChapter = cur.bookUnit === 'chapters';
		const pages = byChapter ? (cur.edition?.pages ?? book.pages) : entryTotal(cur, book.pages);
		const other = byChapter
			? pageAfter(cur.progress, pages, chapters)
			: chapterAt(cur.progress, pages, chapters);
		return {
			toc,
			// Already past them: they are another edition's, the count stays unknown
			...(byChapter && {
				totalUnitsOverride: cur.progress > (chapters?.length ?? Infinity) ? 0 : null
			}),
			...(cur.progress > 0 && other !== null && { progressSecondary: other }),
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

/** A book's editions (#168), through the worker (cached a day); null when it has none to offer. */
export async function bookEditions(boss: PgBoss, mediaId: number) {
	const job: EditionsJob = { mediaId };
	const { editions } = await requestJob<EditionsOutput>(boss, QUEUES.editions, job, 25_000);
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
	if (!(await bookOf(db, userId, entryId))) return 'not_found' as const;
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
