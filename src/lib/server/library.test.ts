import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { fromScale, toScale } from '../labels';
import { createDb } from './db';
import { activityEvents, libraryEntries, media, users } from './db/schema';
import {
	addToLibrary,
	applyChange,
	changeStatus,
	completionDate,
	seenLongAgo,
	bulkStatus,
	clearJournal,
	deleteEvents,
	countByStatus,
	entryMedia,
	groupJournal,
	countNotInterested,
	incrementProgress,
	undoChange,
	setNotInterested,
	setProgress,
	libraryFacets,
	listEntries,
	listViews,
	redateView,
	removeView,
	rewindJournal,
	rewindOf,
	rewindable,
	updateEntry
} from './library';

const TODAY = '2026-11-08';
const entry = (over: Partial<typeof libraryEntries.$inferSelect> = {}) => ({
	id: 1,
	userId: 'u',
	mediaId: 1,
	status: 'planned' as const,
	score: null,
	progress: 0,
	progressSecondary: 0,
	repeatCount: 0,
	totalUnitsOverride: null,
	startedOn: null,
	completedOn: null,
	completedPrecision: 'day' as const,
	completedAtRelease: false,
	review: null,
	reviewSpoiler: false,
	notes: null,
	isFavorite: false,
	isPrivate: false,
	notInterested: false,
	bookUnit: null,
	edition: null,
	toc: null,
	chapterMarks: null,
	coverUrl: null,
	createdAt: new Date(),
	updatedAt: new Date(),
	...over
});
const anime = { type: 'anime' as const, totalUnits: 12, runtimeMinutes: 24 };

describe('groupJournal', () => {
	const at = (iso: string) => new Date(iso);
	const ev = (
		id: number,
		kind: string,
		amount: number | null,
		progressAfter: number | null,
		when: string
	) => ({
		id,
		kind,
		amount,
		progressAfter,
		episodeId: kind === 'episode' ? id : null,
		source: 'manual',
		occurredAt: at(when)
	});

	it('merges consecutive progress of one day into a range (#157)', () => {
		const rows = groupJournal([
			ev(6, 'episode', 1, 6, '2026-11-08T21:00:00Z'),
			ev(5, 'episode', 2, 5, '2026-11-08T20:00:00Z'),
			ev(4, 'episode', 1, 3, '2026-11-08T19:00:00Z'),
			ev(3, 'started', null, null, '2026-11-08T19:00:00Z'),
			// The day before (Paris): its own row
			ev(2, 'episode', 1, 2, '2026-11-07T22:00:00Z'),
			// Not following: a gap (episode 1 skipped by hand, logging nothing)
			ev(1, 'episode', 1, 0, '2026-11-07T21:00:00Z'),
			// Logged before progress_after: left alone
			ev(0, 'episode', 1, null, '2026-11-07T20:00:00Z')
		]);
		expect(rows.map((r) => [r.id, r.amount, r.progressAfter, r.episodeId])).toEqual([
			[6, 4, 6, null],
			[3, null, null, null],
			[2, 1, 2, 2],
			[1, 1, 0, 1],
			[0, 1, null, 0]
		]);
		// A grouped row carries every event it groups: deleting it deletes them all (#164)
		expect(rows.map((r) => r.ids)).toEqual([[6, 5, 4], [3], [2], [1], [0]]);
	});
});

describe('rewindOf (#164)', () => {
	const ev = (
		id: number,
		kind: string,
		amount: number | null,
		after: number | null,
		when: string
	) => ({
		id,
		kind,
		amount,
		progressAfter: after,
		episodeId: null,
		source: 'manual',
		occurredAt: new Date(when)
	});
	// Newest logged first: E1 (started it) yesterday, then E2-E3 tonight, E4 finishing it
	const day1 = '2026-11-07T20:00:00Z';
	const log = [
		ev(6, 'completed', null, null, '2026-11-08T22:00:00Z'),
		ev(5, 'episode', 1, 4, '2026-11-08T22:00:00Z'),
		ev(4, 'episode', 1, 3, '2026-11-08T21:00:00Z'),
		ev(3, 'episode', 1, 2, '2026-11-08T20:00:00Z'),
		ev(2, 'started', null, null, day1),
		ev(1, 'episode', 1, 1, day1)
	];

	it("takes the latest row back with its change's completion", () => {
		expect(rewindOf(log, 4)).toEqual({ rowId: 5, ids: [6, 5, 4, 3], to: 1, restart: false });
	});

	it('goes back to planned when the row started the work', () => {
		expect(rewindOf(log.slice(4), 1)).toEqual({ rowId: 1, ids: [2, 1], to: 0, restart: true });
	});

	it('refuses when the progress moved since, or something was logged after', () => {
		expect(rewindOf(log, 3)).toBeNull();
		const rated = ev(7, 'rated', 80, null, '2026-11-08T23:00:00Z');
		expect(rewindOf([rated, ...log], 4)).toBeNull();
		expect(rewindOf([ev(1, 'started', null, null, day1)], 0)).toBeNull();
	});
});

describe('applyChange', () => {
	it('starts a planned entry on first progress and logs watched minutes', () => {
		const { next, events } = applyChange(entry(), { progress: 2 }, anime, TODAY);
		expect(next).toMatchObject({ status: 'in_progress', progress: 2, startedOn: TODAY });
		expect(events).toEqual([
			{ kind: 'episode', amount: 2, progressAfter: 2, minutes: 48 },
			{ kind: 'started', amount: null, minutes: null }
		]);
	});

	it('completes the entry when the last unit is reached', () => {
		const current = entry({ status: 'in_progress', progress: 11, startedOn: '2026-01-01' });
		const { next, events } = applyChange(current, { progress: 12 }, anime, TODAY);
		expect(next).toMatchObject({
			status: 'completed',
			completedOn: TODAY,
			startedOn: '2026-01-01'
		});
		expect(events.map((e) => e.kind)).toEqual(['episode', 'completed']);
	});

	it('fills progress when marked completed, and caps progress at the total', () => {
		expect(applyChange(entry(), { status: 'completed' }, anime, TODAY).next.progress).toBe(12);
		expect(applyChange(entry(), { progress: 99 }, anime, TODAY).next.progress).toBe(12);
	});

	it("follows the reader's edition page count (#85)", () => {
		const book = { type: 'book' as const, totalUnits: 300, runtimeMinutes: null };
		const reading = entry({ status: 'in_progress', progress: 310, totalUnitsOverride: 350 });
		// Past the catalogue count, capped and completed by the edition's
		expect(applyChange(reading, { progress: 340 }, book, TODAY).next).toMatchObject({
			progress: 340,
			status: 'in_progress'
		});
		expect(applyChange(reading, { progress: 400 }, book, TODAY).next).toMatchObject({
			progress: 350,
			status: 'completed'
		});
		// Lowered to the current page: completes it
		expect(applyChange(reading, { totalUnitsOverride: 310 }, book, TODAY).next.status).toBe(
			'completed'
		);
		// Lowered below: capped and completed, the pages dropped are not logged
		const lowered = applyChange(reading, { totalUnitsOverride: 280 }, book, TODAY);
		expect(lowered.next).toMatchObject({ progress: 280, status: 'completed' });
		expect(lowered.events.map((e) => e.kind)).toEqual(['completed']);
		// Raised on a completed entry: stays completed, the extra pages count as read
		const done = entry({ status: 'completed', progress: 300, completedOn: '2026-01-01' });
		const raised = applyChange(done, { totalUnitsOverride: 320 }, book, TODAY);
		expect(raised.next).toMatchObject({ status: 'completed', progress: 320 });
		expect(raised.events).toEqual([
			{ kind: 'pages', amount: 20, progressAfter: 320, minutes: null }
		]);
		// Back to the catalogue count
		expect(applyChange(reading, { totalUnitsOverride: null }, book, TODAY).next).toMatchObject({
			progress: 300,
			status: 'completed'
		});
	});

	it('keeps an explicit status chosen with the progress', () => {
		const { next } = applyChange(entry(), { progress: 3, status: 'paused' }, anime, TODAY);
		expect(next.status).toBe('paused');
	});

	it('logs a movie runtime on completion, and ratings', () => {
		const movie = { type: 'movie' as const, totalUnits: null, runtimeMinutes: 125 };
		const { events } = applyChange(entry(), { status: 'completed', score: 90 }, movie, TODAY);
		expect(events).toEqual([
			{ kind: 'completed', amount: null, minutes: 125 },
			{ kind: 'rated', amount: 90, minutes: null }
		]);
	});

	it('starts a completed series over on rewatch', () => {
		const current = entry({ status: 'completed', progress: 12, completedOn: '2026-01-01' });
		const { next, events } = applyChange(current, { rewatch: true }, anime, TODAY);
		expect(next).toMatchObject({
			status: 'in_progress',
			progress: 0,
			repeatCount: 1,
			startedOn: TODAY,
			completedOn: null
		});
		expect(next).not.toHaveProperty('rewatch');
		expect(events).toEqual([{ kind: 'started', amount: null, minutes: null }]);
	});

	it('logs a movie rewatch as one more completion', () => {
		const movie = { type: 'movie' as const, totalUnits: null, runtimeMinutes: 125 };
		const current = entry({ status: 'completed', repeatCount: 2, completedOn: '2026-01-01' });
		const { next, events } = applyChange(current, { rewatch: true }, movie, TODAY);
		expect(next).toMatchObject({ status: 'completed', repeatCount: 3, completedOn: TODAY });
		expect(events).toEqual([{ kind: 'completed', amount: null, minutes: 125 }]);
	});

	it('ignores rewatch on an unfinished entry, and logs nothing for a hand-edited count', () => {
		const current = entry({ status: 'in_progress', progress: 3 });
		expect(applyChange(current, { rewatch: true }, anime, TODAY)).toMatchObject({
			next: { progress: 3, repeatCount: 0 },
			events: []
		});
		const edited = applyChange(
			entry({ status: 'completed', progress: 12 }),
			{ repeatCount: 4 },
			anime,
			TODAY
		);
		expect(edited.next.repeatCount).toBe(4);
		expect(edited.events).toEqual([]);
	});
});

describe('catching up (seen before)', () => {
	it('logs what was seen on unknown days, and starts the run without a date', () => {
		const some = applyChange(entry(), { progress: 5, seenBefore: true }, anime, TODAY);
		expect(some.next).toMatchObject({ status: 'in_progress', progress: 5, startedOn: null });
		expect(some.events.map((e) => [e.kind, e.precision])).toEqual([
			['episode', 'unknown'],
			['started', 'unknown']
		]);
		const all = applyChange(entry(), { status: 'completed', seenBefore: true }, anime, TODAY);
		expect(all.next).toMatchObject({ completedOn: null, completedPrecision: 'unknown' });
		expect(all.events.map((e) => [e.kind, e.precision])).toEqual([
			['episode', 'unknown'],
			['completed', 'unknown']
		]);
	});
});

describe('completion dates (#102)', () => {
	const movie = { type: 'movie' as const, totalUnits: null, runtimeMinutes: 125 };
	const done = entry({ status: 'completed', completedOn: TODAY, startedOn: TODAY });

	it('takes a work out for more than a year for one seen long ago', () => {
		expect(seenLongAgo('2010-07-21', TODAY)).toBe(true);
		expect(seenLongAgo('2025-11-07', TODAY)).toBe(true);
		expect(seenLongAgo('2025-11-08', TODAY)).toBe(false);
		expect(seenLongAgo('2026-10-01', TODAY)).toBe(false);
		expect(seenLongAgo(null, TODAY)).toBe(false);
	});

	it('reads the choices of the date picker', () => {
		const at = (choice: string, value = '', release: string | null = '2015-12-18') =>
			completionDate(choice, value, TODAY, release);
		expect(at('today')).toEqual({
			completedOn: TODAY,
			completedPrecision: 'day',
			completedAtRelease: false
		});
		expect(at('yesterday')?.completedOn).toBe('2026-11-07');
		expect(at('release')).toMatchObject({ completedOn: '2015-12-18', completedAtRelease: true });
		expect(at('release', '', null)).toBeNull();
		expect(at('release', '', '2027-01-01')).toBeNull();
		expect(at('day', '2024-03-12')?.completedOn).toBe('2024-03-12');
		expect(at('month', '2024-03')).toMatchObject({
			completedOn: '2024-03-01',
			completedPrecision: 'month'
		});
		expect(at('year', '2019')).toMatchObject({
			completedOn: '2019-01-01',
			completedPrecision: 'year'
		});
		expect(at('unknown')).toMatchObject({ completedOn: null, completedPrecision: 'unknown' });
		for (const [choice, value] of [
			['day', '2030-01-01'],
			['day', '12/03/2024'],
			['month', '2024-13'],
			['year', '19'],
			['nope', '']
		])
			expect(at(choice, value)).toBeNull();
	});

	it('logs a completion today at the moment itself', () => {
		const { events, moved } = applyChange(entry(), { status: 'completed' }, movie, TODAY);
		expect(events[0]).toEqual({ kind: 'completed', amount: null, minutes: 125 });
		expect(moved).toBeUndefined();
	});

	it('dates a completion logged with a past date', () => {
		const { next, events } = applyChange(
			entry(),
			{ status: 'completed', completedOn: '2019-01-01', completedPrecision: 'year' },
			movie,
			TODAY
		);
		expect(next).toMatchObject({ completedOn: '2019-01-01', completedPrecision: 'year' });
		expect(events[0]).toMatchObject({
			kind: 'completed',
			occurredAt: new Date('2019-01-01T12:00:00Z'),
			precision: 'year'
		});
	});

	it('moves the journal event when a completion is redated, and logs nothing new', () => {
		const redated = applyChange(
			done,
			{ completedOn: '2024-03-12', completedAtRelease: true },
			movie,
			TODAY
		);
		expect(redated.events).toEqual([]);
		expect(redated.moved).toEqual({
			occurredAt: new Date('2024-03-12T12:00:00Z'),
			precision: 'day'
		});
		// Unknown: no date kept, the event stays where it is but is marked
		const unknown = applyChange(done, { completedPrecision: 'unknown' }, movie, TODAY);
		expect(unknown.next.completedOn).toBeNull();
		expect(unknown.moved).toEqual({ precision: 'unknown' });
		// Back to today: the event comes back to now
		const back = entry({ ...done, completedOn: '2019-01-01', completedPrecision: 'year' });
		expect(
			applyChange(back, { completedOn: TODAY, completedPrecision: 'day' }, movie, TODAY).moved
		).toEqual({});
		expect(applyChange(done, { score: 80 }, movie, TODAY).moved).toBeUndefined();
	});

	it('adds an earlier viewing as one more dated completion, the entry unchanged', () => {
		const { next, events, moved } = applyChange(
			done,
			{ pastView: { completedOn: '2018-01-01', completedPrecision: 'year' } },
			movie,
			TODAY
		);
		expect(next).toMatchObject({ status: 'completed', completedOn: TODAY, repeatCount: 1 });
		expect(events).toEqual([
			{
				kind: 'completed',
				amount: null,
				minutes: 125,
				occurredAt: new Date('2018-01-01T12:00:00Z'),
				precision: 'year',
				past: true
			}
		]);
		expect(moved).toBeUndefined();
	});

	it('logs "I rewatched it" as the new current viewing', () => {
		const old = entry({ ...done, completedOn: '2021-09-15', completedAtRelease: true });
		const { next, events, moved } = applyChange(
			old,
			{
				rewatched: {
					completedOn: '2024-03-01',
					completedPrecision: 'month',
					completedAtRelease: false
				}
			},
			movie,
			TODAY
		);
		expect(next).toMatchObject({
			status: 'completed',
			repeatCount: 1,
			completedOn: '2024-03-01',
			completedPrecision: 'month',
			completedAtRelease: false
		});
		expect(events).toEqual([
			{
				kind: 'completed',
				amount: null,
				minutes: 125,
				occurredAt: new Date('2024-03-01T12:00:00Z'),
				precision: 'month'
			}
		]);
		expect(moved).toBeUndefined();
		// Only a finished work can have been rewatched
		expect(applyChange(entry(), { rewatched: next }, movie, TODAY).events).toEqual([]);
	});

	it('forgets the completion date when the work is reopened or watched again', () => {
		const old = entry({ ...done, completedOn: '2019-01-01', completedPrecision: 'year' });
		expect(applyChange(old, { status: 'in_progress' }, anime, TODAY).next).toMatchObject({
			completedOn: null,
			completedPrecision: 'day'
		});
		expect(applyChange(old, { rewatch: true }, movie, TODAY).next).toMatchObject({
			completedOn: TODAY,
			completedPrecision: 'day'
		});
	});
});

describe('score scale', () => {
	it('converts between storage (/100) and display scales', () => {
		expect(toScale(95, 10)).toBe(9.5);
		expect(toScale(95, 5)).toBe(4.8);
		expect(toScale(95, 100)).toBe(95);
		expect(fromScale(9.5, 10)).toBe(95);
		expect(fromScale(4, 5)).toBe(80);
		expect(fromScale(12, 10)).toBe(100);
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('library entries in the database', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };

	async function fixture() {
		const [user] = await db
			.insert(users)
			.values({
				email: `lib-${run}-${created.users.length}@test.vulu`,
				username: `lib_${run}_${created.users.length}`
			})
			.returning({ id: users.id });
		const [m] = await db
			.insert(media)
			.values({ type: 'tv', title: `Show ${run}`, totalUnits: 3, runtimeMinutes: 50 })
			.returning({ id: media.id });
		created.users.push(user.id);
		created.media.push(m.id);
		return { userId: user.id, mediaId: m.id };
	}

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('adds once, increments to completion and writes the journal', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		expect(await addToLibrary(db, userId, mediaId)).toBe(id);

		// Only the +1 that finishes the work says so (the rating prompt, #123)
		const changes = [];
		for (let i = 0; i < 3; i++) changes.push(await incrementProgress(db, userId, id));
		expect(changes.map((c) => c?.completed)).toEqual([false, false, true]);
		const [row] = await listEntries(db, userId, { status: 'completed' });
		expect(row).toMatchObject({ id, progress: 3, status: 'completed', type: 'tv' });

		const events = await db
			.select({ kind: activityEvents.kind, minutes: activityEvents.minutes })
			.from(activityEvents)
			.where(eq(activityEvents.userId, userId));
		expect(events.filter((e) => e.kind === 'episode')).toHaveLength(3);
		expect(events.reduce((sum, e) => sum + (e.minutes ?? 0), 0)).toBe(150);
		expect(events.map((e) => e.kind)).toContain('completed');
	});

	it('takes several +1 back at once, completion included', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await incrementProgress(db, userId, id);
		const [before] = await listEntries(db, userId, {});
		const a = await incrementProgress(db, userId, id);
		const b = await incrementProgress(db, userId, id);
		expect(b?.completed).toBe(true);
		const undo = { state: a!.undo!.state, events: [...a!.undo!.events, ...b!.undo!.events] };
		expect(await undoChange(db, randomUUID(), id, undo)).toBe(false);
		expect(await undoChange(db, userId, id, undo)).toBe(true);
		const [after] = await listEntries(db, userId, {});
		expect(after).toMatchObject({ status: 'in_progress', progress: before.progress });
		const events = await db.select().from(activityEvents).where(eq(activityEvents.userId, userId));
		expect(events.filter((e) => e.kind === 'episode')).toHaveLength(1);
		expect(events.some((e) => e.kind === 'completed')).toBe(false);
	});

	it('searches titles without accents, sorts and pages', async () => {
		const { userId, mediaId } = await fixture();
		const [other] = await db
			.insert(media)
			.values({ type: 'movie', title: `Sōsō ${run}` })
			.returning({ id: media.id });
		created.media.push(other.id);
		await addToLibrary(db, userId, mediaId);
		await addToLibrary(db, userId, other.id);

		const found = await listEntries(db, userId, { q: `soso ${run}` });
		expect(found.map((e) => e.mediaId)).toEqual([other.id]);
		expect(await listEntries(db, userId, { q: '100%' })).toEqual([]);

		const byTitle = await listEntries(db, userId, { sort: 'title' });
		expect(byTitle.map((e) => e.mediaId)).toEqual([mediaId, other.id]);
		const page2 = await listEntries(db, userId, { sort: 'title', limit: 1, offset: 1 });
		expect(page2).toMatchObject([{ mediaId: other.id, total: 2 }]);

		// Last seen: a viewing counts (even an old one), a rating does not
		await db.insert(activityEvents).values([
			{ userId, mediaId: other.id, kind: 'completed', occurredAt: new Date('2020-01-01') },
			{ userId, mediaId, kind: 'rated', amount: 80 }
		]);
		const bySeen = await listEntries(db, userId, { sort: 'seen' });
		expect(bySeen.map((e) => e.mediaId)).toEqual([other.id, mediaId]);
	});

	it('filters favorites and counts entries per status', async () => {
		const { userId, mediaId } = await fixture();
		const [other] = await db
			.insert(media)
			.values({ type: 'movie', title: `Fav ${run}` })
			.returning({ id: media.id });
		created.media.push(other.id);
		await addToLibrary(db, userId, mediaId);
		const fav = await addToLibrary(db, userId, other.id);
		await updateEntry(db, userId, fav, { status: 'completed', isFavorite: true });

		const favorites = await listEntries(db, userId, { favorite: true });
		expect(favorites.map((e) => e.id)).toEqual([fav]);
		expect(await countByStatus(db, userId)).toEqual({ planned: 1, completed: 1 });
		expect(await countByStatus(db, userId, { favorite: true })).toEqual({ completed: 1 });
		expect(await countByStatus(db, userId, { type: 'tv' })).toEqual({ planned: 1 });
	});

	it('changes the status of several entries at once, through the usual rules (#129)', async () => {
		const { userId, mediaId } = await fixture();
		const [other] = await db
			.insert(media)
			.values({ type: 'movie', title: `Bulk ${run}`, runtimeMinutes: 100 })
			.returning({ id: media.id });
		created.media.push(other.id);
		const a = await addToLibrary(db, userId, mediaId);
		const b = await addToLibrary(db, userId, other.id);
		const stranger = await fixture();
		const theirs = await addToLibrary(db, stranger.userId, mediaId);

		expect(await bulkStatus(db, userId, [a, b, theirs], 'completed')).toBe(2);
		const rows = await listEntries(db, userId);
		expect(rows.map((r) => r.status)).toEqual(['completed', 'completed']);
		// The rules applied: a completion each in the journal, the movie with its runtime
		const done = await db
			.select({ mediaId: activityEvents.mediaId, minutes: activityEvents.minutes })
			.from(activityEvents)
			.where(eq(activityEvents.userId, userId));
		expect(done).toEqual(
			expect.arrayContaining([
				{ mediaId, minutes: null },
				{ mediaId: other.id, minutes: 100 }
			])
		);
		// Someone else's entry is left alone, and kept out of the works to add to a list
		expect((await listEntries(db, stranger.userId))[0].status).toBe('planned');
		expect(await entryMedia(db, userId, [b, theirs, a])).toEqual([other.id, mediaId]);
	});

	it('filters on genre, length and decade, tabs included', async () => {
		const { userId, mediaId } = await fixture();
		const [film] = await db
			.insert(media)
			.values({
				type: 'movie',
				title: `Filter ${run}`,
				runtimeMinutes: 120,
				startDate: '1994-05-01',
				extra: { genres: ['Drame', 'Crime'] }
			})
			.returning({ id: media.id });
		created.media.push(film.id);
		await addToLibrary(db, userId, mediaId);
		await addToLibrary(db, userId, film.id);

		const found = async (f: Parameters<typeof listEntries>[2]) =>
			(await listEntries(db, userId, f)).map((r) => r.mediaId);
		expect(await found({ genre: 'Crime' })).toEqual([film.id]);
		expect(await found({ genre: 'drama' })).toEqual([film.id]); // whatever its provider calls it
		expect(await found({ genre: 'Comédie' })).toEqual([]);
		expect(await found({ length: 'longer' })).toEqual([film.id]);
		expect(await found({ length: 'medium' })).toEqual([mediaId]); // 50 min an episode
		expect(await found({ decade: 1990, length: 'long' })).toEqual([]);
		expect(await countByStatus(db, userId, { decade: 1990 })).toEqual({ planned: 1 });
		expect(await libraryFacets(db, userId)).toEqual({
			genres: ['crime', 'drama'],
			decades: [1990]
		});
	});

	it('mutes a work as "not interested" without touching its status or journal (#140)', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, id, { status: 'in_progress', progress: 3 });
		const before = await db.select().from(activityEvents).where(eq(activityEvents.userId, userId));

		expect(await setNotInterested(db, userId, id, true)).toBe(true);
		const [muted] = await listEntries(db, userId, { notInterested: true });
		expect(muted).toMatchObject({ id, status: 'in_progress', progress: 3, notInterested: true });
		expect(await listEntries(db, userId, { notInterested: false })).toEqual([]);
		expect(await countNotInterested(db, userId)).toBe(1);
		const after = await db.select().from(activityEvents).where(eq(activityEvents.userId, userId));
		expect(after).toHaveLength(before.length);

		await setNotInterested(db, userId, id, false);
		expect(await countNotInterested(db, userId)).toBe(0);
		// Not someone else's entry
		const stranger = await fixture();
		expect(await setNotInterested(db, stranger.userId, id, true)).toBe(false);
	});

	it('moves the completion event when the date changes (#102)', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, id, { status: 'completed' });
		await updateEntry(db, userId, id, { completedOn: '2024-03-01', completedPrecision: 'month' });
		const events = await db
			.select({
				kind: activityEvents.kind,
				at: activityEvents.occurredAt,
				precision: activityEvents.precision
			})
			.from(activityEvents)
			.where(eq(activityEvents.userId, userId));
		expect(events.filter((e) => e.kind === 'completed')).toEqual([
			{ kind: 'completed', at: new Date('2024-03-01T12:00:00Z'), precision: 'month' }
		]);
		// The episodes logged with it move along: they were not seen today either
		expect(events.filter((e) => e.kind === 'episode')).toEqual([
			{ kind: 'episode', at: new Date('2024-03-01T12:00:00Z'), precision: 'month' }
		]);
	});

	it('lists, redates and removes past viewings, never the current one (#102)', async () => {
		const { userId, mediaId } = await fixture();
		const entryId = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, entryId, { status: 'completed' });
		await updateEntry(db, userId, entryId, {
			pastView: { completedOn: '2018-05-01', completedPrecision: 'month' }
		});
		await updateEntry(db, userId, entryId, {
			pastView: { completedOn: null, completedPrecision: 'unknown' }
		});
		const views = await listViews(db, userId, mediaId);
		// Newest first, the undated one last
		expect(views.map((v) => v.precision)).toEqual([null, 'month', 'unknown']);
		const [current, past] = views;
		const view = { entryId, mediaId, status: 'completed' as const };
		const year = { completedOn: '2017-01-01', completedPrecision: 'year' as const };

		expect(await redateView(db, userId, view, current.id, year)).toBe(false);
		expect(await redateView(db, userId, view, past.id, year)).toBe(true);
		expect((await listViews(db, userId, mediaId))[1]).toMatchObject({
			id: past.id,
			occurredAt: new Date('2017-01-01T12:00:00Z'),
			precision: 'year'
		});

		// Redating the entry moves its own completion, not the earlier viewing added after it
		await updateEntry(db, userId, entryId, {
			completedOn: '2020-06-01',
			completedPrecision: 'month'
		});
		expect((await listViews(db, userId, mediaId)).find((v) => v.id === current.id)).toMatchObject({
			occurredAt: new Date('2020-06-01T12:00:00Z'),
			precision: 'month'
		});

		expect(await removeView(db, userId, view, current.id)).toBe(false);
		expect(await removeView(db, userId, view, past.id)).toBe(true);
		expect(await listViews(db, userId, mediaId)).toHaveLength(2);
		const [entry] = await listEntries(db, userId);
		expect(entry).toMatchObject({ status: 'completed' });
		const [{ repeatCount }] = await db
			.select({ repeatCount: libraryEntries.repeatCount })
			.from(libraryEntries)
			.where(eq(libraryEntries.id, entryId));
		expect(repeatCount).toBe(1);
	});

	it('deletes journal events, never the entry, and only the owner (#164)', async () => {
		const { userId, mediaId } = await fixture();
		const other = await fixture();
		const entryId = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, entryId, { progress: 1 });
		await updateEntry(db, userId, entryId, { progress: 2 });
		await updateEntry(db, userId, entryId, { progress: 3 });
		const journal = () =>
			db
				.select({ id: activityEvents.id, kind: activityEvents.kind })
				.from(activityEvents)
				.where(eq(activityEvents.userId, userId))
				.orderBy(activityEvents.id);
		const events = await journal();
		expect(events.map((e) => e.kind)).toEqual([
			'episode',
			'started',
			'episode',
			'episode',
			'completed'
		]);
		const [ep1, , ep2, ep3, completed] = events.map((e) => e.id);

		// Someone else, or another work: nothing goes
		expect(await deleteEvents(db, other.userId, mediaId, [ep1])).toBe(0);
		expect(await deleteEvents(db, userId, other.mediaId, [ep1])).toBe(0);
		// A grouped row: both its events; the completion stays (the viewings list removes it)
		expect(await deleteEvents(db, userId, mediaId, [ep2, ep3, completed])).toBe(2);
		expect((await journal()).map((e) => e.id)).toEqual([ep1, events[1].id, completed]);
		// The entry is as it was
		expect(await listEntries(db, userId)).toMatchObject([{ status: 'completed', progress: 3 }]);

		expect(await clearJournal(db, other.userId, mediaId)).toBe(0);
		expect(await clearJournal(db, userId, mediaId)).toBe(2);
		expect((await journal()).map((e) => e.kind)).toEqual(['completed']);
		expect(await listEntries(db, userId)).toMatchObject([{ status: 'completed', progress: 3 }]);
	});

	it('takes the latest progress back with its row, only for the owner (#164)', async () => {
		const { userId, mediaId } = await fixture();
		const other = await fixture();
		const entryId = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, entryId, { status: 'in_progress' });
		await updateEntry(db, userId, entryId, { progress: 3 });
		const rewind = await rewindable(db, userId, mediaId);
		// The last episodes finished it: their completion goes too, the start stays
		expect(rewind).toMatchObject({ to: 0, restart: false });
		expect(await rewindJournal(db, other.userId, mediaId, rewind!.rowId)).toBe(false);
		expect(await rewindJournal(db, userId, mediaId, rewind!.rowId + 1)).toBe(false);
		expect(await rewindJournal(db, userId, mediaId, rewind!.rowId)).toBe(true);
		expect(await listEntries(db, userId)).toMatchObject([{ status: 'in_progress', progress: 0 }]);
		const kinds = await db
			.select({ kind: activityEvents.kind })
			.from(activityEvents)
			.where(eq(activityEvents.userId, userId));
		expect(kinds.map((k) => k.kind)).toEqual(['started']);
		// Nothing left to take back
		expect(await rewindable(db, userId, mediaId)).toBeNull();
	});

	it("refuses to update another user's entry", async () => {
		const owner = await fixture();
		const other = await fixture();
		const id = await addToLibrary(db, owner.userId, owner.mediaId);
		expect(await updateEntry(db, other.userId, id, { progress: 1 })).toBe(false);
		expect(await listEntries(db, owner.userId)).toMatchObject([{ progress: 0 }]);
	});

	it('jumps to a page from the home card, capped (#138)', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		const kinds = async () =>
			(
				await db
					.select({ kind: activityEvents.kind, amount: activityEvents.amount })
					.from(activityEvents)
					.where(eq(activityEvents.userId, userId))
					.orderBy(activityEvents.id)
			).map((e) => `${e.kind}${e.amount ? `:${e.amount}` : ''}`);

		const jump = await setProgress(db, userId, id, 2);
		expect(jump).toMatchObject({ completed: false, score: null, progress: 2 });
		expect(await listEntries(db, userId)).toMatchObject([{ status: 'in_progress', progress: 2 }]);
		// One event for the jump, not one per unit
		expect(await kinds()).toEqual(['episode:2', 'started']);

		// Past the end: capped at the total, and the work is finished
		const end = await setProgress(db, userId, id, 99);
		expect(end).toMatchObject({ completed: true, score: null, progress: 3 });
		expect(await listEntries(db, userId)).toMatchObject([{ status: 'completed', progress: 3 }]);
		expect(await kinds()).toEqual(['episode:2', 'started', 'episode:1', 'completed']);

		const other = await fixture();
		expect(await setProgress(db, other.userId, id, 1)).toBeNull();
	});

	it('changes the status from the home menu', async () => {
		const { userId, mediaId } = await fixture();
		const id = await addToLibrary(db, userId, mediaId);
		await incrementProgress(db, userId, id);
		const kinds = async () =>
			(
				await db
					.select({ kind: activityEvents.kind })
					.from(activityEvents)
					.where(eq(activityEvents.userId, userId))
					.orderBy(activityEvents.id)
			).map((e) => e.kind);
		const before = await kinds();
		expect(before).toEqual(['episode', 'started']);

		expect(await changeStatus(db, userId, id, 'paused')).toMatchObject({ completed: false });
		expect(await listEntries(db, userId)).toMatchObject([{ status: 'paused', progress: 1 }]);
		expect(await kinds()).toEqual([...before, 'status_changed']);

		// "Terminé" fills the progress
		expect(await changeStatus(db, userId, id, 'completed')).toMatchObject({ completed: true });
		expect(await listEntries(db, userId)).toMatchObject([{ status: 'completed', progress: 3 }]);
		expect(await kinds()).toEqual([...before, 'status_changed', 'episode', 'completed']);

		// Someone else's entry cannot be touched
		const other = await fixture();
		expect(await changeStatus(db, other.userId, id, 'dropped')).toBeNull();
	});
});
