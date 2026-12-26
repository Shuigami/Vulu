// The long press menu on any work (#151): the viewer's entry for a work, and the status change or
// addition made from it, through the usual library rules.
import { and, eq } from 'drizzle-orm';
import { entryTotal, type EntryStatus, type MediaType } from '../labels';
import type { Db } from './db';
import { libraryEntries, media } from './db/schema';
import { addToLibrary, changeEntry, setNotInterested, type EntryChange } from './library';

/** What the menu needs of the viewer's entry for a work. */
export type MenuEntry = {
	id: number;
	status: EntryStatus;
	type: MediaType;
	progress: number;
	/** The edition's count when set, else the work's. */
	totalUnits: number | null;
	score: number | null;
	notInterested: boolean;
};

/** The viewer's entry for `mediaId`, null when the work is not in their library. */
export async function menuEntry(db: Db, userId: string, mediaId: number) {
	const [row] = await db
		.select({
			id: libraryEntries.id,
			status: libraryEntries.status,
			type: media.type,
			progress: libraryEntries.progress,
			override: libraryEntries.totalUnitsOverride,
			bookUnit: libraryEntries.bookUnit,
			total: media.totalUnits,
			score: libraryEntries.score,
			notInterested: libraryEntries.notInterested
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
	if (!row) return null;
	const { override, total, bookUnit, ...entry } = row;
	return {
		...entry,
		totalUnits: entryTotal({ bookUnit, totalUnitsOverride: override }, total)
	} satisfies MenuEntry;
}

/**
 * Sets the status of the user's entry for `mediaId`, adding the work first when it is not in the
 * library (planned, then the status through the usual rules: dates, progress filled when
 * completed). Null when the work does not exist.
 */
export async function setWorkStatus(
	db: Db,
	userId: string,
	mediaId: number,
	status: EntryStatus,
	seenBefore = false
): Promise<(EntryChange & { added: boolean }) | null> {
	const [work] = await db.select({ id: media.id }).from(media).where(eq(media.id, mediaId));
	if (!work) return null;
	const existing = await menuEntry(db, userId, mediaId);
	const entryId = existing?.id ?? (await addToLibrary(db, userId, mediaId));
	const change = await changeEntry(db, userId, entryId, { status, seenBefore });
	return change && { ...change, added: !existing };
}

/** "Not interested any more" (#140) on the user's entry for `mediaId`, or back; false if none. */
export async function muteWork(db: Db, userId: string, mediaId: number, on: boolean) {
	const entry = await menuEntry(db, userId, mediaId);
	return entry ? setNotInterested(db, userId, entry.id, on) : false;
}
