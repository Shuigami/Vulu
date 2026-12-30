// The long press menu on any work (#151): the viewer's entry for a work, and the status change or
// addition made from it, through the usual library rules.
import { and, eq } from 'drizzle-orm';
import { type EntryStatus, type MediaType } from '../labels';
import type { CompletedOn } from '../completed-on';
import type { Db } from './db';
import { libraryEntries, media, mediaExternalIds, provider } from './db/schema';
import {
	addToLibrary,
	changeEntry,
	completionDate,
	entryTotalSql,
	seenLongAgo,
	setNotInterested,
	type EntryChange
} from './library';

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

/**
 * The work a card names: `media`, its id, else `provider` and `externalId`, looked up in the
 * catalogue. Null when it is not there (yet).
 */
export async function catalogueId(db: Db, params: URLSearchParams) {
	const id = Number(params.get('media'));
	if (Number.isInteger(id) && id > 0) return id;
	const from = provider.enumValues.find((p) => p === params.get('provider'));
	const externalId = params.get('externalId');
	if (!from || !externalId) return null;
	const [row] = await db
		.select({ mediaId: mediaExternalIds.mediaId })
		.from(mediaExternalIds)
		.where(and(eq(mediaExternalIds.provider, from), eq(mediaExternalIds.externalId, externalId)));
	return row?.mediaId ?? null;
}

/** The viewer's entry for `mediaId`, null when the work is not in their library. */
export async function menuEntry(db: Db, userId: string, mediaId: number) {
	const [row] = await db
		.select({
			id: libraryEntries.id,
			status: libraryEntries.status,
			type: media.type,
			progress: libraryEntries.progress,
			total: entryTotalSql,
			score: libraryEntries.score,
			notInterested: libraryEntries.notInterested
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
	if (!row) return null;
	const { total, ...entry } = row;
	return { ...entry, totalUnits: total } satisfies MenuEntry;
}

/**
 * Sets the status of the user's entry for `mediaId`, adding the work first when it is not in the
 * library (planned, then the status through the usual rules: dates, progress filled when
 * completed). Null when the work does not exist. `seenBefore`: 'guess' when nothing was asked: several
 * episodes at once, or a work out for long, were seen on unknown days, anything else today; `date`
 * says which.
 */
export async function setWorkStatus(
	db: Db,
	userId: string,
	mediaId: number,
	status: EntryStatus,
	seenBefore: boolean | 'guess' = false
): Promise<(EntryChange & { added: boolean; date?: CompletedOn }) | null> {
	const [work] = await db
		.select({ type: media.type, release: media.startDate })
		.from(media)
		.where(eq(media.id, mediaId));
	if (!work) return null;
	const existing = await menuEntry(db, userId, mediaId);
	const entryId = existing?.id ?? (await addToLibrary(db, userId, mediaId));
	const today = new Date().toISOString().slice(0, 10);
	const before =
		seenBefore === 'guess'
			? work.type === 'tv' || work.type === 'anime' || seenLongAgo(work.release, today)
			: seenBefore;
	const change = await changeEntry(db, userId, entryId, { status, seenBefore: before });
	return (
		change && {
			...change,
			added: !existing,
			...(seenBefore === 'guess' && {
				date: completionDate(before ? 'unknown' : 'today', '', today, null)!
			})
		}
	);
}

/** "Not interested any more" (#140) on the user's entry for `mediaId`, or back; false if none. */
export async function muteWork(db: Db, userId: string, mediaId: number, on: boolean) {
	const entry = await menuEntry(db, userId, mediaId);
	return entry ? setNotInterested(db, userId, entry.id, on) : false;
}
