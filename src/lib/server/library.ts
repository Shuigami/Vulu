// Library entries: current state in library_entries, history in activity_events (docs/v1-spec.md).
import { GENRE_KEYS, namesOfGenre } from '../genres';
import { titleSql } from './titles';
import { randomUUID } from 'node:crypto';
import {
	and,
	desc,
	eq,
	gt,
	gte,
	inArray,
	isNotNull,
	isNull,
	like,
	lt,
	notLike,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import {
	chapterAt,
	chaptersOf,
	markers,
	markPage,
	marksRead,
	otherUnit,
	pageAfter,
	type Chapter,
	type PlaceUndo,
	type Toc
} from '../book-progress';
import { entryTotal, type BookUnit, type MediaType } from '../labels';
import { dayKey } from './calendar';
import type { Db } from './db';
import {
	activityEvents,
	episodeViews,
	episodes,
	libraryEntries,
	media,
	mediaTitles,
	users
} from './db/schema';

type Entry = typeof libraryEntries.$inferSelect;
type EventInsert = typeof activityEvents.$inferInsert;

export type EntryPatch = Partial<
	Pick<
		Entry,
		| 'status'
		| 'progress'
		| 'progressSecondary'
		| 'repeatCount'
		| 'totalUnitsOverride'
		| 'score'
		| 'startedOn'
		| 'completedOn'
		| 'completedPrecision'
		| 'completedAtRelease'
		| 'notes'
		| 'review'
		| 'reviewSpoiler'
		| 'isFavorite'
		| 'isPrivate'
		| 'notInterested'
		| 'bookUnit'
		| 'edition'
		| 'coverUrl'
		| 'toc'
		| 'chapterMarks'
	>
> & {
	/**
	 * The progress was carried to another total (book unit #167, edition #168): no progress event,
	 * the status stays.
	 */
	rescaled?: true;
	/**
	 * Catching up: what this change covers was seen before, on an unknown day. Its journal events
	 * are undated (in no day, streak or year of the stats), and so is a completion it makes.
	 */
	seenBefore?: boolean;
	/** Rewatch / reread a completed work: +1 repeat, progress starts over (a movie is logged again). */
	rewatch?: true;
	/** A viewing finished before this one (#102): +1 repeat and a dated completion, nothing else. */
	pastView?: CompletionDate;
	/**
	 * "I rewatched it" on a completed entry (#102): +1 repeat, and this finished viewing becomes
	 * the current one (the entry takes its date, a new completion is logged).
	 */
	rewatched?: Pick<Entry, 'completedOn' | 'completedPrecision' | 'completedAtRelease'>;
};
type CompletionDate = Pick<Entry, 'completedOn' | 'completedPrecision'>;

type MediaInfo = {
	type: MediaType;
	totalUnits: number | null;
	runtimeMinutes: number | null;
	/** Books: the work's chapters (`media.extra.toc`), any language's. */
	chapters?: Chapter[] | null;
};
type Event = Pick<EventInsert, 'kind' | 'amount' | 'minutes'> &
	Partial<Pick<EventInsert, 'progressAfter'>> &
	Partial<Pick<EventInsert, 'occurredAt' | 'precision'>> & { past?: true };
/** Earlier viewings are keyed `past:<uuid>`, so the current run's completion is told apart. */
const PAST = 'past:';
const notPast = or(isNull(activityEvents.dedupKey), notLike(activityEvents.dedupKey, `${PAST}%`));
/** The completion that ended the entry's current run: the latest one that is not an earlier viewing. */
const currentCompletion = (userId: string, mediaId: number) =>
	sql`(select max(${activityEvents.id}) from ${activityEvents}
		where ${activityEvents.userId} = ${userId}
		and ${activityEvents.mediaId} = ${mediaId}
		and ${activityEvents.kind} = 'completed'
		and (${activityEvents.dedupKey} is null or ${activityEvents.dedupKey} not like ${`${PAST}%`}))`;
/**
 * Dates a completion's journal event, and the progress logged with it (same transaction, so same
 * moment): the last episodes were seen the day the work was finished.
 */
async function redateCompletion(db: Pick<Db, 'update'>, completion: SQL | number, when: Dated) {
	const at = { occurredAt: when.occurredAt ?? sql`now()`, precision: when.precision ?? null };
	await db
		.update(activityEvents)
		.set(at)
		.where(
			and(
				inArray(activityEvents.kind, ['episode', 'chapter', 'volume', 'pages']),
				sql`(${activityEvents.userId}, ${activityEvents.mediaId}, ${activityEvents.occurredAt}) =
					(select c.user_id, c.media_id, c.occurred_at from ${activityEvents} c where c.id = ${completion})`
			)
		);
	await db.update(activityEvents).set(at).where(eq(activityEvents.id, completion));
}

/**
 * Screen time of episode events from the episodes they cover, whose lengths differ (a pilot, a
 * finale); from the show's usual runtime when some of them are unknown.
 */
export const setEpisodeMinutes = (db: Pick<Db, 'execute'>, where: SQL) =>
	db.execute(sql`
		update activity_events a set minutes = coalesce((
			select case when count(coalesce(e.runtime_minutes, m.runtime_minutes)) = a.amount
				then sum(coalesce(e.runtime_minutes, m.runtime_minutes)) end
			from episodes e
			where e.media_id = a.media_id
			and e.absolute_number > coalesce(a.progress_after, a.amount) - a.amount
			and e.absolute_number <= coalesce(a.progress_after, a.amount)
		), m.runtime_minutes * a.amount, a.minutes)
		from media m
		where m.id = a.media_id and a.kind = 'episode' and ${where}`);

/** When a completion happened, for its journal event; empty = right now. */
type Dated = Partial<Pick<EventInsert, 'occurredAt' | 'precision'>>;

const DAY_MS = 86_400_000;

/**
 * The completion date picked by the user (#102): today, yesterday, at release, an exact day,
 * a month (`YYYY-MM`), a year (`YYYY`) or unknown. Null when invalid or in the future.
 */
export function completionDate(
	choice: string,
	value: string,
	today: string,
	release: string | null
): Pick<Entry, 'completedOn' | 'completedPrecision' | 'completedAtRelease'> | null {
	const day = (completedOn: string | null, completedPrecision: Entry['completedPrecision']) =>
		completedOn === null || completedOn <= today
			? { completedOn, completedPrecision, completedAtRelease: false }
			: null;
	if (choice === 'today') return day(today, 'day');
	if (choice === 'yesterday')
		return day(new Date(Date.parse(today) - DAY_MS).toISOString().slice(0, 10), 'day');
	if (choice === 'release')
		return release && release <= today
			? { completedOn: release, completedPrecision: 'day', completedAtRelease: true }
			: null;
	if (choice === 'unknown') return day(null, 'unknown');
	const valid = (d: string) => !Number.isNaN(Date.parse(d)) && d >= '1900';
	if (choice === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(value) && valid(value))
		return day(value, 'day');
	if (choice === 'month' && /^\d{4}-\d{2}$/.test(value) && valid(`${value}-01`))
		return day(`${value}-01`, 'month');
	if (choice === 'year' && /^\d{4}$/.test(value) && valid(`${value}-01-01`))
		return day(`${value}-01-01`, 'year');
	return null;
}

/**
 * A work added as already seen was most likely seen long ago when it has been out for more than a
 * year: its completion is then undated instead of today's.
 */
export const seenLongAgo = (release: string | null, today: string) =>
	release !== null && release < `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;

/** The journal timestamp of a completion: midday UTC (the same day in Paris), or now when today. */
function completionMoment(e: CompletionDate, today: string): Dated {
	if (e.completedPrecision === 'unknown') return { precision: 'unknown' };
	if (!e.completedOn || (e.completedOn === today && e.completedPrecision === 'day')) return {};
	return {
		occurredAt: new Date(`${e.completedOn}T12:00:00Z`),
		precision: e.completedPrecision
	};
}

const progressKind = { tv: 'episode', anime: 'episode', manga: 'chapter', book: 'pages' } as const;

/** The pages of the book the reader holds, whatever unit they count in. */
const bookPages = (e: Entry, m: MediaInfo) =>
	(e.bookUnit !== 'chapters' && e.totalUnitsOverride) || e.edition?.pages || m.totalUnits;

/**
 * Keeps the page and the chapter together when the table of contents, else the reader's own marks,
 * place the chapters: the one given moves the other. Without places, each stays what the reader
 * last gave.
 */
function placeInBook(
	current: Entry,
	next: Entry,
	patch: EntryPatch,
	m: MediaInfo,
	total: number | null,
	chapters: Chapter[] | null
) {
	const byChapter = next.bookUnit === 'chapters';
	const pages = bookPages(next, m);
	/** The other unit's marker for `n` of one unit. */
	const other = (n: number, chapter: boolean) =>
		chapter
			? (pageAfter(n, pages, chapters) ?? markPage(n, next.chapterMarks))
			: (chapterAt(n, pages, chapters) ?? marksRead(n, next.chapterMarks));
	const last = byChapter ? pages : (chapters?.length ?? null);
	if (last) next.progressSecondary = Math.min(next.progressSecondary, last);
	if (patch.progress !== undefined && patch.progress !== current.progress) {
		const at = Math.min(next.progress, total ?? next.progress);
		if (patch.progressSecondary === undefined)
			next.progressSecondary =
				other(at, byChapter) ??
				(at === 0 ? 0 : total && at >= total && last ? last : next.progressSecondary);
	} else if (
		patch.progressSecondary !== undefined &&
		patch.progressSecondary !== current.progressSecondary
	)
		next.progress = other(next.progressSecondary, !byChapter) ?? next.progress;
	else if (next.status === 'completed' && current.status !== 'completed' && last)
		next.progressSecondary = last;
}

/**
 * Applies a user change and the automatic rules, and lists the activity events it produces.
 * Pure, so the rules are easy to test.
 */
export function applyChange(
	current: Entry,
	{ rewatch, pastView, rewatched, rescaled, seenBefore, ...patch }: EntryPatch,
	m: MediaInfo,
	today: string
): { next: Entry; events: Event[]; moved?: Dated } {
	// Only a finished work can be started again; dates then describe the current run
	const again = rewatch && current.status === 'completed';
	if (pastView) patch.repeatCount = current.repeatCount + 1;
	const rewatchedNow = !!rewatched && current.status === 'completed';
	if (rewatchedNow) Object.assign(patch, rewatched, { repeatCount: current.repeatCount + 1 });
	if (again) {
		patch.repeatCount = current.repeatCount + 1;
		patch.completedPrecision = 'day';
		patch.completedAtRelease = false;
		if (m.type === 'movie') patch.completedOn = today;
		else {
			patch.status = 'in_progress';
			patch.progress = 0;
			patch.progressSecondary = 0;
			patch.startedOn = today;
			patch.completedOn = null;
		}
	}
	const next = { ...current, ...patch };
	// The user's edition may have another page count than the catalogue (#85); a book by chapter
	// only has the reader's count (#167)
	const chapters = m.type === 'book' ? (next.toc ?? m.chapters ?? null) : null;
	// A chapter past the table of contents: it is another edition's, the reader is right
	if (
		next.bookUnit === 'chapters' &&
		next.totalUnitsOverride === null &&
		chapters &&
		next.progress > chapters.length
	)
		next.totalUnitsOverride = 0;
	const total = entryTotal(next, m.totalUnits, chapters?.length);
	if (m.type === 'book' && !rescaled) placeInBook(current, next, patch, m, total, chapters);
	const totalChanged =
		next.totalUnitsOverride !== current.totalUnitsOverride || next.bookUnit !== current.bookUnit;

	next.progress = Math.max(0, total ? Math.min(next.progress, total) : next.progress);
	next.progressSecondary = Math.max(0, next.progressSecondary);
	next.repeatCount = Math.max(0, next.repeatCount);

	// Status follows progress unless the user changed the status in the same edit.
	// A new total completes an entry it reaches, but never reopens a completed one.
	const moved = next.progress !== current.progress;
	// Books: only the other marker was given (a chapter, tracking by page): it starts the work too,
	// and its last unit ends it
	const aside = m.type === 'book' && next.bookUnit === current.bookUnit && !rescaled;
	const marked = aside ? next.progressSecondary - current.progressSecondary : 0;
	if (patch.status === undefined && !moved && marked > 0) {
		const last = next.bookUnit === 'chapters' ? bookPages(next, m) : (chapters?.length ?? null);
		if (last && next.progressSecondary >= last) next.status = 'completed';
		else if (['planned', 'completed'].includes(next.status)) next.status = 'in_progress';
	}
	if (patch.status === undefined && (moved || totalChanged) && !rescaled) {
		if (total && next.progress === total) next.status = 'completed';
		else if (moved && next.progress > 0 && ['planned', 'completed'].includes(next.status))
			next.status = 'in_progress';
	}
	if (next.status === 'completed' && total && patch.progress === undefined) next.progress = total;
	if (!seenBefore && (next.status === 'in_progress' || next.status === 'completed'))
		next.startedOn ??= today;
	if (seenBefore && current.status !== 'completed' && patch.completedOn === undefined)
		next.completedPrecision = 'unknown';
	// A completion is dated today unless the user said otherwise (#102); only finished works have one
	if (next.status !== 'completed') {
		// Reopened: a later completion is dated then, not at this one's day
		if (current.status === 'completed' && patch.completedOn === undefined) next.completedOn = null;
		next.completedPrecision = 'day';
		next.completedAtRelease = false;
	} else if (next.completedPrecision === 'unknown') next.completedOn = null;
	else next.completedOn ??= today;
	const when = completionMoment(next, today);

	const undated: Dated = seenBefore ? { precision: 'unknown' } : {};
	const events: Event[] = [];
	const delta = next.progress - current.progress;
	if (delta > 0 && m.type !== 'movie' && !rescaled) {
		const perUnit = m.type === 'tv' || m.type === 'anime' ? m.runtimeMinutes : null;
		events.push({
			kind: m.type === 'book' && next.bookUnit === 'chapters' ? 'chapter' : progressKind[m.type],
			amount: delta,
			progressAfter: next.progress,
			minutes: perUnit ? perUnit * delta : null,
			...undated
		});
	} else if (!moved && marked > 0 && patch.progressSecondary !== undefined) {
		events.push({
			kind: next.bookUnit === 'chapters' ? 'pages' : 'chapter',
			amount: marked,
			progressAfter: next.progressSecondary,
			minutes: null
		});
	}
	if (next.status !== current.status) {
		if (next.status === 'completed') {
			events.push({
				kind: 'completed',
				amount: null,
				minutes: m.type === 'movie' ? m.runtimeMinutes : null,
				...when
			});
		} else if (next.status === 'in_progress' && (current.status === 'planned' || again)) {
			events.push({ kind: 'started', amount: null, minutes: null, ...undated });
		} else {
			events.push({ kind: 'status_changed', amount: null, minutes: null });
		}
	}
	if (rewatchedNow)
		events.push({
			kind: 'completed',
			amount: null,
			minutes: m.type === 'movie' ? m.runtimeMinutes : null,
			...when
		});
	if (pastView)
		events.push({
			kind: 'completed',
			amount: null,
			minutes: m.type === 'movie' ? m.runtimeMinutes : null,
			...completionMoment(pastView, today),
			past: true
		});
	// A movie has no progress: watching it again is one more completion
	if (again && m.type === 'movie')
		events.push({ kind: 'completed', amount: null, minutes: m.runtimeMinutes });
	if (next.score !== null && next.score !== current.score) {
		events.push({ kind: 'rated', amount: next.score, minutes: null });
	}
	// The date of a past completion changed: its journal event moves with it (stats, feeds)
	const redated =
		current.status === 'completed' &&
		next.status === 'completed' &&
		!pastView &&
		!events.some((e) => e.kind === 'completed') &&
		(next.completedOn !== current.completedOn ||
			next.completedPrecision !== current.completedPrecision);
	return { next, events, moved: redated ? when : undefined };
}

/**
 * Adds a media to the user's library (status "planned"); returns the entry id, existing or new.
 * A book takes the member's unit (#167), frozen there: changing the setting later never
 * reinterprets its progress.
 */
export async function addToLibrary(db: Db, userId: string, mediaId: number): Promise<number> {
	const [created] = await db
		.insert(libraryEntries)
		.values({
			userId,
			mediaId,
			bookUnit: sql`(select ${users.bookUnit} from ${users}
				where ${users.id} = ${userId}
				and (select ${media.type} from ${media} where ${media.id} = ${mediaId}) = 'book')`
		})
		.onConflictDoNothing()
		.returning({ id: libraryEntries.id });
	if (created) return created.id;
	const [existing] = await db
		.select({ id: libraryEntries.id })
		.from(libraryEntries)
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
	return existing.id;
}

export type UpdateOptions = {
	today?: string;
	/** Who made the change (journal "source"); manual by default. */
	source?: (typeof activityEvents.$inferInsert)['source'];
	/**
	 * Makes the change idempotent: its events are keyed `${dedupKey}:${kind}`, and a change whose
	 * key was already journaled is skipped (webhooks are often delivered twice).
	 */
	dedupKey?: string;
	/** The episode marked, kept on the progress event. */
	episodeId?: number;
	/**
	 * Undoes a change made a moment ago: these journal events (the user's, for this entry's work)
	 * are deleted, and the change restoring the previous state logs nothing.
	 */
	revert?: number[];
	/**
	 * Called inside the transaction with the entry before and after the change and the journaled
	 * event ids.
	 */
	onApplied?: (applied: { previous: Entry; next: Entry; eventIds: number[] }) => void;
};

/**
 * Updates one of the user's entries. Returns false if it is not theirs, 'duplicate' when the
 * dedup key was already applied, true otherwise.
 */
export async function updateEntry(
	db: Db,
	userId: string,
	entryId: number,
	patch: EntryPatch | ((current: Entry) => EntryPatch),
	opts: UpdateOptions = {}
): Promise<boolean | 'duplicate'> {
	const today = opts.today ?? new Date().toISOString().slice(0, 10);
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select({
				entry: libraryEntries,
				type: media.type,
				totalUnits: media.totalUnits,
				runtimeMinutes: media.runtimeMinutes,
				toc: sql<Toc | null>`case when ${media.type} = 'book' then ${media.extra} -> 'toc' end`
			})
			.from(libraryEntries)
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.where(and(eq(libraryEntries.id, entryId), eq(libraryEntries.userId, userId)))
			.for('update', { of: libraryEntries });
		if (!row) return false;
		// After the lock: a replay running at the same time waits, then sees this one's events
		if (opts.dedupKey) {
			const [seen] = await tx
				.select({ id: activityEvents.id })
				.from(activityEvents)
				.where(
					and(
						eq(activityEvents.userId, userId),
						like(activityEvents.dedupKey, `${opts.dedupKey}:%`)
					)
				)
				.limit(1);
			if (seen) return 'duplicate';
		}

		const p = typeof patch === 'function' ? patch(row.entry) : patch;
		const {
			next,
			events: logged,
			moved
		} = applyChange(row.entry, p, { ...row, chapters: chaptersOf(null, row.toc) }, today);
		const events = opts.revert ? [] : logged;
		if (opts.revert?.length)
			await tx
				.delete(activityEvents)
				.where(
					and(
						inArray(activityEvents.id, opts.revert),
						eq(activityEvents.userId, userId),
						eq(activityEvents.mediaId, row.entry.mediaId)
					)
				);
		const { status, progress, progressSecondary, repeatCount, score, startedOn, completedOn } =
			next;
		const { notes, review, reviewSpoiler, isFavorite, isPrivate, mediaId, totalUnitsOverride } =
			next;
		const { completedPrecision, completedAtRelease, notInterested, bookUnit, edition } = next;
		const { coverUrl, toc, chapterMarks } = next;
		await tx
			.update(libraryEntries)
			.set({
				bookUnit,
				edition,
				coverUrl,
				toc,
				chapterMarks,
				status,
				progress,
				progressSecondary,
				repeatCount,
				totalUnitsOverride,
				score,
				startedOn,
				completedOn,
				completedPrecision,
				completedAtRelease,
				notes,
				review,
				reviewSpoiler,
				isFavorite,
				isPrivate,
				notInterested
			})
			.where(eq(libraryEntries.id, entryId));
		if (moved && !opts.revert)
			await redateCompletion(tx, currentCompletion(userId, mediaId), moved);
		let eventIds: number[] = [];
		if (events.length) {
			// A concurrent delivery of the same webhook fails here on the unique dedup key
			const inserted = await tx
				.insert(activityEvents)
				.values(
					events.map(({ past, ...e }) => ({
						...e,
						userId,
						mediaId,
						episodeId: e.kind === 'episode' ? opts.episodeId : undefined,
						source: opts.source ?? 'manual',
						dedupKey: past
							? `${PAST}${randomUUID()}`
							: opts.dedupKey && `${opts.dedupKey}:${e.kind}`
					}))
				)
				.returning({ id: activityEvents.id });
			eventIds = inserted.map((e) => e.id);
			if (events.some((e) => e.kind === 'episode'))
				await setEpisodeMinutes(tx, sql`${inArray(sql`a.id`, eventIds)}`);
		}
		opts.onApplied?.({ previous: row.entry, next, eventIds });
		return true;
	});
}

/** What a change made from a card did. */
export type EntryChange = {
	/** The change finished the work (it was not completed before): time to ask for a rating. */
	completed: boolean;
	/** The entry's score after the change, null when not rated. */
	score: number | null;
	mediaId: number;
	/** The progress after the change. */
	progress: number;
	/** A +1 or a book's place: what takes the change back for a few seconds (`undoChange`). */
	undo?: PlaceUndo;
};

/** What a change of page or chapter can move, to put it back. */
const placeState = (e: Entry): PlaceUndo['state'] => ({
	status: e.status,
	progress: e.progress,
	progressSecondary: e.progressSecondary,
	bookUnit: e.bookUnit === 'chapters' || e.bookUnit === 'pages' ? e.bookUnit : null,
	totalUnitsOverride: e.totalUnitsOverride,
	chapterMarks: e.chapterMarks,
	startedOn: e.startedOn,
	completedOn: e.completedOn,
	completedPrecision: e.completedPrecision,
	completedAtRelease: e.completedAtRelease
});

/** Applies `patch` through `updateEntry`; null when the entry is not the user's. */
export async function changeEntry(
	db: Db,
	userId: string,
	entryId: number,
	patch: EntryPatch | ((current: Entry) => EntryPatch),
	undoable = false
): Promise<EntryChange | null> {
	let change: EntryChange | null = null;
	const ok = await updateEntry(db, userId, entryId, patch, {
		onApplied: ({ previous, next, eventIds }) => {
			change = {
				completed: previous.status !== 'completed' && next.status === 'completed',
				score: next.score,
				mediaId: next.mediaId,
				progress: next.progress,
				...(undoable && { undo: { state: placeState(previous), events: eventIds } })
			};
		}
	});
	return ok ? change : null;
}

/** +1 episode / chapter / page, used by the "En cours" page. */
export const incrementProgress = (db: Db, userId: string, entryId: number) =>
	changeEntry(db, userId, entryId, (e) => ({ progress: e.progress + 1 }), true);

/** Puts an entry back as it was before a change made a moment ago, its events deleted. */
export const undoChange = async (
	db: Db,
	userId: string,
	entryId: number,
	{ state, events }: PlaceUndo
) => (await updateEntry(db, userId, entryId, state, { revert: events })) === true;

/** Jumps to a page / chapter / episode (#138); the usual rules cap it and follow with the status. */
export const setProgress = (
	db: Db,
	userId: string,
	entryId: number,
	progress: number,
	seenBefore = false
) => changeEntry(db, userId, entryId, { progress, seenBefore });

/**
 * Where the reader closed their book: a page or a chapter, whichever they looked at. The first
 * marker of a book not started picks the unit it is counted in.
 */
export const setBookPlace = (db: Db, userId: string, entryId: number, unit: BookUnit, n: number) =>
	changeEntry(
		db,
		userId,
		entryId,
		(cur): EntryPatch => {
			if ((cur.bookUnit ?? 'pages') === unit) return { progress: n };
			const { page, chapter } = markers(cur);
			if (n > 0 && !page && !chapter && cur.status !== 'completed')
				return { bookUnit: unit, totalUnitsOverride: null, progress: n };
			return { progressSecondary: n };
		},
		true
	);

/** Quick status change (home page menu); null if the entry is not the user's. */
export const changeStatus = (
	db: Db,
	userId: string,
	entryId: number,
	status: Entry['status'],
	seenBefore = false
) => changeEntry(db, userId, entryId, { status, seenBefore });

/** "Not interested any more" (#140): hides its releases, logs nothing (not a status change). */
export const setNotInterested = (db: Db, userId: string, entryId: number, on: boolean) =>
	updateEntry(db, userId, entryId, { notInterested: on });

/**
 * Library multi-select (#129): one status for several entries, each through `updateEntry` (its
 * rules and journal), all or nothing. Returns how many were the user's.
 */
export function bulkStatus(
	db: Db,
	userId: string,
	entryIds: number[],
	status: Entry['status'],
	seenBefore = false
) {
	return db.transaction(async (tx) => {
		let changed = 0;
		// The transaction stands in for the database: updateEntry nests a savepoint in it
		for (const id of entryIds)
			if (await updateEntry(tx as unknown as Db, userId, id, { status, seenBefore })) changed++;
		return changed;
	});
}

/** The works of some of the user's entries, in the order given (others' entries are left out). */
export async function entryMedia(db: Db, userId: string, entryIds: number[]) {
	const rows = await db
		.select({ id: libraryEntries.id, mediaId: libraryEntries.mediaId })
		.from(libraryEntries)
		.where(and(eq(libraryEntries.userId, userId), inArray(libraryEntries.id, entryIds)));
	const media = new Map(rows.map((r) => [r.id, r.mediaId]));
	return entryIds.flatMap((id) => media.get(id) ?? []);
}

/** "Revoir" / "Relire" on a completed entry. */
export const rewatchEntry = (db: Db, userId: string, entryId: number) =>
	updateEntry(db, userId, entryId, { rewatch: true });

/**
 * The completions of a work (#102), newest first, undated ones last. `current`: the one that
 * finished the entry's current run (dated with the entry, never removed on its own).
 */
export async function listViews(db: Db, userId: string, mediaId: number) {
	const rows = await db
		.select({
			id: activityEvents.id,
			occurredAt: activityEvents.occurredAt,
			precision: activityEvents.precision,
			past: sql<boolean>`not ${notPast}`
		})
		.from(activityEvents)
		.where(
			and(
				eq(activityEvents.userId, userId),
				eq(activityEvents.mediaId, mediaId),
				eq(activityEvents.kind, 'completed')
			)
		)
		.orderBy(
			sql`${activityEvents.precision} is not distinct from 'unknown'`,
			sql`${activityEvents.occurredAt} desc`,
			sql`${activityEvents.id} desc`
		);
	return rows;
}

/** The latest completion of the user's work: the current run's when the entry is completed. */
async function currentView(db: Db, userId: string, mediaId: number) {
	const [row] = await db
		.select({ id: sql<number | null>`${currentCompletion(userId, mediaId)}`.mapWith(Number) })
		.from(sql`(select 1) as one`);
	return row?.id ?? null;
}

type ViewTarget = { entryId: number; mediaId: number; status: Entry['status'] };

/** Whether `eventId` is the completion that dates the entry itself (redated through the entry). */
export const isCurrentView = async (db: Db, userId: string, e: ViewTarget, eventId: number) =>
	e.status === 'completed' && (await currentView(db, userId, e.mediaId)) === eventId;

/** Redates a past completion (not the current run's): only its journal event moves. */
export async function redateView(
	db: Db,
	userId: string,
	e: ViewTarget,
	eventId: number,
	date: CompletionDate,
	today = new Date().toISOString().slice(0, 10)
) {
	if (await isCurrentView(db, userId, e, eventId)) return false;
	const when = completionMoment(date, today);
	return db.transaction(async (tx) => {
		const [event] = await tx
			.select({ id: activityEvents.id })
			.from(activityEvents)
			.where(
				and(
					eq(activityEvents.id, eventId),
					eq(activityEvents.userId, userId),
					eq(activityEvents.mediaId, e.mediaId),
					eq(activityEvents.kind, 'completed')
				)
			);
		if (event) await redateCompletion(tx, event.id, when);
		return !!event;
	});
}

/** Removes a past completion (logged by mistake): its event goes, one repeat less. */
export async function removeView(db: Db, userId: string, e: ViewTarget, eventId: number) {
	if (await isCurrentView(db, userId, e, eventId)) return false;
	const [event] = await db
		.select({ id: activityEvents.id })
		.from(activityEvents)
		.where(
			and(
				eq(activityEvents.id, eventId),
				eq(activityEvents.userId, userId),
				eq(activityEvents.mediaId, e.mediaId),
				eq(activityEvents.kind, 'completed')
			)
		);
	if (!event) return false;
	return updateEntry(
		db,
		userId,
		e.entryId,
		(cur) => ({ repeatCount: Math.max(0, cur.repeatCount - 1) }),
		{ revert: [eventId] }
	);
}

export async function removeEntry(db: Db, userId: string, entryId: number) {
	await db
		.delete(libraryEntries)
		.where(and(eq(libraryEntries.id, entryId), eq(libraryEntries.userId, userId)));
}

export const LIBRARY_SORTS = ['updated', 'seen', 'added', 'title', 'score'] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

const sortOrder = {
	updated: [sql`${libraryEntries.updatedAt} desc`],
	// Last time a unit was seen or the work finished; imports date these at the original viewing,
	// or at the entry's creation when the source gave no date: those sort last
	seen: [
		sql`(select max(${activityEvents.occurredAt}) from ${activityEvents}
			where ${activityEvents.userId} = ${libraryEntries.userId}
			and ${activityEvents.mediaId} = ${libraryEntries.mediaId}
			and ${activityEvents.kind} in ('episode', 'chapter', 'volume', 'pages', 'completed')
			and ${activityEvents.precision} is distinct from 'unknown'
			and not (${activityEvents.source} = 'import'
				and ${activityEvents.occurredAt} = ${libraryEntries.createdAt})) desc nulls last`
	],
	added: [sql`${libraryEntries.createdAt} desc`],
	// Getters: the title is the request's language (#180), read when the query is built
	get title() {
		return [sql`lower(${titleSql()})`];
	},
	get score() {
		return [sql`${libraryEntries.score} desc nulls last`, sql`lower(${titleSql()})`];
	}
} satisfies Record<LibrarySort, unknown[]>;

/** Length of a film or of one episode, in minutes: from (included) and up to (excluded). */
export const LIBRARY_LENGTHS = {
	short: [1, 30],
	medium: [30, 60],
	long: [60, 120],
	longer: [120, null]
} as const;
export type LibraryLength = keyof typeof LIBRARY_LENGTHS;

/** Library filters on the work itself. */
export type WorkFilters = {
	type?: MediaType;
	/** Several types (the stats page); none: all. */
	types?: MediaType[];
	/** A key of `genres.ts`, or a provider's name for one it does not know. */
	genre?: string;
	length?: LibraryLength;
	/** First year of a decade: 1990 for the 90s. */
	decade?: number;
};
const releaseYear = sql<number>`extract(year from ${media.startDate})::int`;
const decadeOf = sql<number>`(${releaseYear} / 10 * 10)`;

function ofWork({ type, types, genre, length, decade }: WorkFilters) {
	const [min, max] = length ? LIBRARY_LENGTHS[length] : [null, null];
	return and(
		type ? eq(media.type, type) : undefined,
		types?.length ? inArray(media.type, types) : undefined,
		genre
			? sql`${media.extra} -> 'genres' ?| array[${sql.join(
					namesOfGenre(genre).map((n) => sql`${n}`),
					sql`, `
				)}]::text[]`
			: undefined,
		min !== null ? gte(media.runtimeMinutes, min) : undefined,
		max !== null ? lt(media.runtimeMinutes, max) : undefined,
		decade !== undefined ? sql`${decadeOf} = ${decade}` : undefined
	);
}

/** The genres (most frequent first) and decades found in the user's library, to filter it. */
export async function libraryFacets(db: Db, userId: string, type?: MediaType) {
	const mine = and(eq(libraryEntries.userId, userId), ofWork({ type }));
	const [genres, decades] = await Promise.all([
		db
			.select({ name: sql<string>`g.name` })
			.from(libraryEntries)
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.innerJoin(mediaGenreNames, sql`true`)
			.where(mine)
			.groupBy(sql`g.name`)
			.orderBy(sql`count(*) desc`, sql`g.name`),
		db
			.selectDistinct({ decade: decadeOf })
			.from(libraryEntries)
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.where(and(mine, isNotNull(media.startDate)))
			.orderBy(sql`1 desc`)
	]);
	return { genres: genres.map((g) => g.name), decades: decades.map((d) => d.decade) };
}

/** Number of the user's entries per status, for the library tabs (type and favorite filters apply). */
export async function countByStatus(
	db: Db,
	userId: string,
	filters: WorkFilters & { favorite?: boolean; unrated?: boolean } = {}
) {
	const rows = await db
		.select({ status: libraryEntries.status, count: sql<number>`count(*)::int` })
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				ofWork(filters),
				filters.favorite ? eq(libraryEntries.isFavorite, true) : undefined,
				filters.unrated ? unratedEntry : undefined
			)
		)
		.groupBy(libraryEntries.status);
	return Object.fromEntries(rows.map((r) => [r.status, r.count])) as Partial<
		Record<Entry['status'], number>
	>;
}

/** Finished without a score: what "Rate one by one" goes through. */
const unratedEntry = and(eq(libraryEntries.status, 'completed'), isNull(libraryEntries.score));

/** Finished without a known date: out of the stats of a period. */
const undatedEntry = and(
	eq(libraryEntries.status, 'completed'),
	sql`(${libraryEntries.completedOn} is null or ${libraryEntries.completedPrecision} = 'unknown')`
);

/** How many of the user's finished works have no date, and how many are finished in all. */
export async function countUndated(db: Db, userId: string, types?: MediaType[]) {
	const [row] = await db
		.select({
			undated: sql<number>`(count(*) filter (where ${undatedEntry}))::int`,
			finished: sql<number>`count(*)::int`
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				eq(libraryEntries.status, 'completed'),
				ofWork({ types })
			)
		);
	return row;
}

export async function countUnrated(db: Db, userId: string, type?: MediaType) {
	const [row] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(and(eq(libraryEntries.userId, userId), ofWork({ type }), unratedEntry));
	return row.count;
}

/** How many of the user's entries are muted as "not interested" (#140): the library's filter. */
export async function countNotInterested(db: Db, userId: string) {
	const [row] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(libraryEntries)
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.notInterested, true)));
	return row.count;
}

/**
 * The cover the reader sees for their entry: their own photo of a book, else the edition read
 * (#168), else the work's. Joined with `media` and (left joined) `library_entries`.
 */
export const entryPosterSql = sql<string | null>`coalesce(${libraryEntries.coverUrl},
	${libraryEntries.edition} ->> 'cover', ${media.posterUrl})`;

// Genres come from the provider, kept in media.extra (the genres tables are not filled). Each
// provider's names become the keys of `genres.ts`, one row per genre of the work.
export const mediaGenreNames = sql`lateral (
	select distinct coalesce(k.key, n.name) as name
	from jsonb_array_elements_text(coalesce(${media.extra} -> 'genres', '[]')) as n(name)
	left join lateral jsonb_array_elements_text(${JSON.stringify(GENRE_KEYS)}::jsonb -> n.name) as k(key) on true
) as g`;

/** The chapters of a book: those of the reader's EPUB, else of its table of contents. */
export const chapterCountSql = sql<number | null>`coalesce(
	case when jsonb_typeof(${libraryEntries.toc}) = 'array' then jsonb_array_length(${libraryEntries.toc}) end,
	case when jsonb_typeof(${media.extra} -> 'toc') = 'object' then
		(select jsonb_array_length(value) from jsonb_each(${media.extra} -> 'toc') limit 1) end)`;

/** An entry's total in its unit (`entryTotal` in SQL). */
export const entryTotalSql = sql<
	number | null
>`nullif(coalesce(${libraryEntries.totalUnitsOverride},
	case when ${libraryEntries.bookUnit} = 'chapters' then ${chapterCountSql}
	else ${media.totalUnits} end), 0)`;

/**
 * The user's entries with their media, most recently updated first by default.
 * `q` matches any title of the work (accents and case ignored); `total` is the count before paging.
 */
export function listEntries(
	db: Db,
	userId: string,
	filters: WorkFilters & {
		status?: Entry['status'];
		favorite?: boolean;
		/** Finished without a score. */
		unrated?: boolean;
		/** Finished without a known date. */
		undated?: boolean;
		/** true: only works muted as "not interested" (#140); false: leaves them out. */
		notInterested?: boolean;
		q?: string;
		sort?: LibrarySort;
		limit?: number;
		offset?: number;
	} = {}
) {
	const pattern = filters.q && `%${filters.q.replace(/[\\%_]/g, '\\$&')}%`;
	return db
		.select({
			id: libraryEntries.id,
			status: libraryEntries.status,
			progress: libraryEntries.progress,
			progressSecondary: libraryEntries.progressSecondary,
			score: libraryEntries.score,
			isFavorite: libraryEntries.isFavorite,
			notInterested: libraryEntries.notInterested,
			updatedAt: libraryEntries.updatedAt,
			mediaId: media.id,
			type: media.type,
			// The edition read (#168): its title and cover are the reader's (or their own photo)
			title: sql<string>`coalesce(${libraryEntries.edition} ->> 'title', ${titleSql()})`,
			posterUrl: entryPosterSql,
			bookUnit: libraryEntries.bookUnit,
			totalUnits: entryTotalSql,
			// Books: what the other marker counts in (a chapter beside the page, or the reverse)
			chapters: sql<number | null>`case when ${media.type} = 'book' then ${chapterCountSql} end`,
			pages: sql<number | null>`case when ${media.type} = 'book' then coalesce(
				(${libraryEntries.edition} ->> 'pages')::int, ${media.totalUnits}) end`,
			year: sql<number | null>`extract(year from ${media.startDate})::int`,
			startDate: media.startDate,
			total: sql<number>`(count(*) over ())::int`
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				ofWork(filters),
				filters.status ? eq(libraryEntries.status, filters.status) : undefined,
				filters.favorite ? eq(libraryEntries.isFavorite, true) : undefined,
				filters.unrated ? unratedEntry : undefined,
				filters.undated ? undatedEntry : undefined,
				filters.notInterested !== undefined
					? eq(libraryEntries.notInterested, filters.notInterested)
					: undefined,
				pattern
					? sql`(f_unaccent(lower(${media.title})) like f_unaccent(lower(${pattern}))
						or exists (select 1 from ${mediaTitles} where ${mediaTitles.mediaId} = ${media.id}
						and f_unaccent(lower(${mediaTitles.title})) like f_unaccent(lower(${pattern}))))`
					: undefined
			)
		)
		.orderBy(...sortOrder[filters.sort ?? 'updated'], sql`${libraryEntries.id} desc`)
		.limit(filters.limit ?? 10_000)
		.offset(filters.offset ?? 0);
}

type JournalRow = {
	id: number;
	/** Rows of several works (the history, #175): only one work's progress is merged */
	mediaId?: number;
	kind: string;
	amount: number | null;
	progressAfter: number | null;
	episodeId: number | null;
	source: string;
	occurredAt: Date;
};

/**
 * The media page's journal (#157), newest first: consecutive progress events of one day that
 * follow each other (episode 3, then 4, then 5) become one range, labelled by the progress they
 * reached. Events logged before `progress_after` stay as they are.
 */
export function groupJournal<T extends JournalRow>(rows: T[]): (T & { ids: number[] })[] {
	const out: (T & { ids: number[] })[] = [];
	for (const r of rows) {
		const g = out.at(-1);
		if (
			g &&
			['episode', 'chapter', 'pages'].includes(r.kind) &&
			g.kind === r.kind &&
			g.mediaId === r.mediaId &&
			g.source === r.source &&
			g.progressAfter !== null &&
			r.progressAfter !== null &&
			r.progressAfter === g.progressAfter - (g.amount ?? 0) &&
			dayKey(g.occurredAt) === dayKey(r.occurredAt)
		) {
			// A range has no single episode
			out[out.length - 1] = {
				...g,
				amount: (g.amount ?? 0) + (r.amount ?? 0),
				episodeId: null,
				ids: [...g.ids, r.id]
			};
		} else out.push({ ...r, ids: [r.id] });
	}
	return out;
}

// Journal deletions (#164): the events only, never the entry (progress, status, score and dates
// are edited from the tracking card). Stats, the recap and feeds read the journal, so the events
// leave them; reactions and comments go with them (cascade). Completions stay: the viewings list
// removes them (`removeView`, one repeat less, the current run's kept).
const forgettable = (userId: string, mediaId: number) =>
	and(
		eq(activityEvents.userId, userId),
		eq(activityEvents.mediaId, mediaId),
		sql`${activityEvents.kind} <> 'completed'`
	);

/** Deletes some of the user's journal events of a work (a row, grouped rows: all of theirs). */
export async function deleteEvents(db: Db, userId: string, mediaId: number, ids: number[]) {
	if (!ids.length) return 0;
	const deleted = await db
		.delete(activityEvents)
		.where(and(forgettable(userId, mediaId), inArray(activityEvents.id, ids)))
		.returning({ id: activityEvents.id });
	return deleted.length;
}

/** Deletes the user's whole journal of a work, completions aside. */
export async function clearJournal(db: Db, userId: string, mediaId: number) {
	const deleted = await db
		.delete(activityEvents)
		.where(forgettable(userId, mediaId))
		.returning({ id: activityEvents.id });
	return deleted.length;
}

const PROGRESS_KINDS = ['episode', 'chapter', 'pages'];

/** The journal row a deletion can also take back (#164), and where the progress goes back to. */
export type Rewind = {
	/** The journal row (its newest event, as `groupJournal` ids it). */
	rowId: number;
	/** Its events and those the same changes logged with them (completion, start). */
	ids: number[];
	/** The progress before the row. */
	to: number;
	/** The row started the work: it goes back to planned. */
	restart: boolean;
};

/**
 * The latest progress row, when taking it back is unambiguous: nothing was logged after its
 * changes, and the progress is still the one it reached (a Jellyfin scrobble of the wrong show,
 * a +1 too many). Older rows, statuses and ratings are only deleted, never taken back.
 */
export async function rewindable(db: Db, userId: string, mediaId: number): Promise<Rewind | null> {
	const [entry] = await db
		.select({
			progress: libraryEntries.progress,
			bookUnit: libraryEntries.bookUnit,
			type: media.type
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
	if (!entry) return null;
	// In the order they were logged: one change's events share its transaction's moment
	const events = await db
		.select({
			id: activityEvents.id,
			kind: activityEvents.kind,
			amount: activityEvents.amount,
			progressAfter: activityEvents.progressAfter,
			episodeId: activityEvents.episodeId,
			source: activityEvents.source,
			occurredAt: activityEvents.occurredAt
		})
		.from(activityEvents)
		.where(and(eq(activityEvents.userId, userId), eq(activityEvents.mediaId, mediaId)))
		.orderBy(desc(activityEvents.id))
		.limit(60);
	const rewind = rewindOf(events, entry.progress);
	// A book's other marker (a chapter, counting pages) is not what the progress goes back to
	const other = otherUnit(entry.bookUnit) === 'chapters' ? 'chapter' : 'pages';
	const row = events.find((e) => e.id === rewind?.rowId);
	return entry.type === 'book' && row?.kind === other ? null : rewind;
}

type LoggedEvent = Parameters<typeof groupJournal>[0][number];

/** `rewindable` on the work's latest events (newest logged first); pure, for the tests. */
export function rewindOf(events: LoggedEvent[], progress: number): Rewind | null {
	const at = events.findIndex((e) => PROGRESS_KINDS.includes(e.kind));
	const last = events[at];
	if (!last || last.progressAfter === null || last.progressAfter !== progress) return null;
	const sameChange = (e: LoggedEvent, of: LoggedEvent) =>
		['completed', 'started'].includes(e.kind) && e.occurredAt.getTime() === of.occurredAt.getTime();
	// Logged after it: only what its own change logged with it (a completion, a start)
	if (!events.slice(0, at).every((e) => sameChange(e, last))) return null;
	const row = groupJournal(events.slice(at))[0];
	const oldest = events.find((e) => e.id === row.ids.at(-1))!;
	// The event logged just after the row's oldest one, if its change started the work
	const after = events[events.indexOf(oldest) - 1];
	const to = row.progressAfter! - (row.amount ?? 0);
	const restart = to === 0 && !!after && after.kind === 'started' && sameChange(after, oldest);
	return {
		rowId: row.id,
		ids: [
			...events.slice(0, at).map((e) => e.id),
			...row.ids,
			...(restart && !row.ids.includes(after.id) ? [after.id] : [])
		].filter((id, i, all) => all.indexOf(id) === i),
		to,
		restart
	};
}

/**
 * Deletes the latest progress row and takes the progress back to where it was before it; the
 * status follows (a completion it made is undone, a start it made goes back to planned). The
 * episodes past it are not seen any more in the current run. False when the row cannot be taken
 * back (any more).
 */
export async function rewindJournal(db: Db, userId: string, mediaId: number, rowId: number) {
	const rewind = await rewindable(db, userId, mediaId);
	if (!rewind || rewind.rowId !== rowId) return false;
	const [entry] = await db
		.select({
			id: libraryEntries.id,
			status: libraryEntries.status,
			startedOn: libraryEntries.startedOn
		})
		.from(libraryEntries)
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
	const patch: EntryPatch = { progress: rewind.to };
	if (rewind.restart) Object.assign(patch, { status: 'planned', startedOn: null });
	else if (entry.status === 'completed') patch.status = 'in_progress';
	const ok = await updateEntry(db, userId, entry.id, patch, { revert: rewind.ids });
	if (ok !== true) return false;
	await db.delete(episodeViews).where(
		and(
			eq(episodeViews.userId, userId),
			entry.startedOn
				? gte(episodeViews.viewedAt, new Date(`${entry.startedOn}T00:00:00Z`))
				: undefined,
			inArray(
				episodeViews.episodeId,
				db
					.select({ id: episodes.id })
					.from(episodes)
					.where(and(eq(episodes.mediaId, mediaId), gt(episodes.absoluteNumber, rewind.to)))
			)
		)
	);
	return true;
}
