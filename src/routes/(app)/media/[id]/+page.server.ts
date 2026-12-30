import { localWork, synopsisNote } from '#lib/server/titles.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import { volumeSiblings } from '#lib/server/volumes.ts';
import { and, desc, eq, sum } from 'drizzle-orm';
import { db, getBoss } from '#lib/server/app.ts';
import { QUEUES, type ImportJob } from '#lib/server/jobs.ts';
import { requireUser, viewerId as viewerOf } from '#lib/server/guard.ts';
import {
	describeAirDate,
	episodeLabel,
	eventWhen,
	nextEpisode,
	startOfToday,
	timeAgo
} from '#lib/server/calendar.ts';
import {
	activityEvents,
	libraryEntries,
	media,
	mediaExternalIds,
	mediaRedirects
} from '#lib/server/db/schema.ts';
import { staleCredits } from '#lib/server/catalogue.ts';
import { shownRatings } from '#lib/server/ratings.ts';
import {
	addToLibrary,
	changeEntry,
	clearJournal,
	completionDate,
	deleteEvents,
	groupJournal,
	isCurrentView,
	listViews,
	redateView,
	removeEntry,
	removeView,
	rewatchEntry,
	setBookPlace,
	rewindJournal,
	rewindable,
	updateEntry,
	type EntryPatch,
	seenLongAgo
} from '#lib/server/library.ts';
import {
	addToList,
	createList,
	listsForMedia,
	parseListInput,
	removeFromList
} from '#lib/server/lists.ts';
import {
	episodeToRate,
	formatNextSeason,
	markEpisode,
	markSeason,
	nextSeasons,
	seasonList
} from '#lib/server/episodes.ts';
import { likeReview, mediaEntries, ratingSummary } from '#lib/server/social.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { fromScale, isBookUnit, isEntryStatus } from '#lib/labels.ts';
import {
	bookEditions,
	chapterSuggestion,
	MARK_OPS,
	markBook,
	parseChapters,
	parsePlaceUndo,
	removeCover,
	saveCover,
	setBookUnit,
	setChapters,
	setEdition,
	undoPlace
} from '#lib/server/books.ts';
import { isbn13 } from '#lib/book-titles.ts';
import type { BookEdition } from '#lib/server/providers/types.ts';
import type { Actions, PageServerLoad } from './$types';

const parseId = (raw: string, locale: Locale) => {
	const id = Number(raw);
	if (!Number.isInteger(id) || id <= 0) error(404, messages(locale).errors.workNotFound);
	return id;
};

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const id = parseId(params.id, locals.locale);
	const [m] = await db.select().from(media).where(eq(media.id, id));
	if (!m) {
		// Merged into another record of the same book: its page
		const [moved] = await db
			.select({ to: mediaRedirects.mediaId })
			.from(mediaRedirects)
			.where(eq(mediaRedirects.fromId, id));
		if (moved) redirect(308, `/media/${moved.to}${url.search}`);
		error(404, messages(locals.locale).errors.workNotFound);
	}
	const [entry] = await db
		.select()
		.from(libraryEntries)
		.where(and(eq(libraryEntries.mediaId, id), eq(libraryEntries.userId, viewerOf(locals))));
	const externalIds = await db
		.select({
			provider: mediaExternalIds.provider,
			externalId: mediaExternalIds.externalId,
			isPrimary: mediaExternalIds.isPrimary
		})
		.from(mediaExternalIds)
		.where(eq(mediaExternalIds.mediaId, id))
		.orderBy(desc(mediaExternalIds.isPrimary));
	const [next, seasonNext] = await Promise.all([
		nextEpisode(db, id, startOfToday()),
		m.type === 'tv' || m.type === 'anime' ? nextSeasons(db, [id]) : new Map()
	]);
	const upcoming = next && {
		episode: episodeLabel(next, locals.locale),
		...describeAirDate(next.airDate!, locals.locale)
	};
	const viewerId = viewerOf(locals);
	const franchise = m.type === 'anime' && !!m.totalUnitsSecondary;
	const mine = and(eq(activityEvents.mediaId, id), eq(activityEvents.userId, viewerId));
	const [ratings, followed, reviews, journal, [time], lists, seasons, views] = await Promise.all([
		ratingSummary(db, id, viewerId),
		mediaEntries(db, id, viewerId, { followedOnly: true, limit: 24 }),
		mediaEntries(db, id, viewerId, { reviewsOnly: true }),
		db
			.select({
				id: activityEvents.id,
				kind: activityEvents.kind,
				amount: activityEvents.amount,
				progressAfter: activityEvents.progressAfter,
				episodeId: activityEvents.episodeId,
				source: activityEvents.source,
				occurredAt: activityEvents.occurredAt,
				precision: activityEvents.precision
			})
			.from(activityEvents)
			.where(mine)
			.orderBy(desc(activityEvents.occurredAt), desc(activityEvents.id))
			// Grouped by day below: read more so a binge still leaves a dozen rows
			.limit(60)
			.then((rows) => groupJournal(rows).slice(0, 12)),
		db
			.select({ minutes: sum(activityEvents.minutes).mapWith(Number) })
			.from(activityEvents)
			.where(mine),
		listsForMedia(db, viewerId, id),
		// Anime without a TMDB match only have their upcoming episodes: the progress grid stays.
		// Franchises (AniList seasons chained, docs/franchises-anime.md) always have theirs.
		m.type === 'tv' || franchise || typeof m.extra.tmdbId === 'string'
			? seasonList(db, id, viewerId, entry ?? null, locals.locale)
			: [],
		entry ? listViews(db, viewerId, id) : []
	]);
	// The latest progress row can also take the progress back when deleted (#164)
	const rewind = entry ? await rewindable(db, viewerId, id) : null;
	// The completion that ended the current run is dated with the entry (`completedDate`)
	const currentView =
		entry?.status === 'completed'
			? Math.max(...views.filter((v) => !v.past).map((v) => v.id))
			: null;
	// Imports only fetch episodes of airing shows: fetch a finished show's on its first visit.
	// Anime never matched on TMDB (`tmdbId` absent; null once tried) get their first try.
	const animeUntried =
		m.type === 'anime' &&
		m.extra.format !== 'MOVIE' &&
		!!m.startDate &&
		// Matched before its French synopsis was kept too
		(!('tmdbId' in m.extra) || (!!m.extra.tmdbId && !('i18n' in m.extra)));
	if (
		((m.type === 'tv' || (franchise && m.status !== 'announced')) && !seasons.length) ||
		animeUntried
	)
		getBoss()
			.then((boss) =>
				boss.send(QUEUES.syncEpisodes, { mediaId: id }, { singletonKey: `episodes:${id}` })
			)
			.catch((err) => console.error('[media] episode sync not queued', err));
	// Works stored before credits (#156) or their people's ids (#159): re-imported on their first
	// visit, ahead of the backfill
	const primary = externalIds.find((e) => e.isPrimary);
	if (primary && staleCredits(m.extra, m.type)) {
		const { provider, externalId } = primary;
		const job: ImportJob = { type: m.type, provider, externalId, refresh: true };
		getBoss()
			.then((boss) => boss.send(QUEUES.importMedia, job, { singletonKey: `credits:${id}` }))
			.catch((err) => console.error('[media] credits import not queued', err));
	}
	return {
		// Title and synopsis in the page's language (#180)
		media: { ...m, ...localWork(m, locals.locale) },
		synopsisNote: synopsisNote(m, locals.locale),
		entry: entry ?? null,
		// A book by chapter without its count (#167): what to suggest
		// Its other records and languages are being gathered (books.ts): the page reloads for them
		gathering: !!primary && m.type === 'book' && staleCredits(m.extra, m.type),
		chapterHint:
			m.type === 'book' &&
			entry?.bookUnit === 'chapters' &&
			!entry.totalUnitsOverride &&
			!entry.toc &&
			!m.extra.toc
				? await chapterSuggestion(db, id, entry.edition)
				: null,
		// The primary first; a book's other records and ISBNs only serve to recognise it
		externalIds: externalIds.slice(0, 1),
		upcoming,
		/** Between seasons, the announced one (#152) */
		nextSeason: formatNextSeason(seasonNext.get(id), locals.locale),
		ratings,
		// TMDB, AniList or Open Library, then IMDb, Trakt, MyAnimeList, Google Books (#165, #172)
		providerRatings: shownRatings(m.type, m.extra),
		followed,
		reviews: reviews.map(({ updatedAt, ...r }) => ({
			...r,
			when: timeAgo(updatedAt, locals.locale)
		})),
		journal: journal.map(({ occurredAt, precision, ...e }) => ({
			...e,
			when: eventWhen(occurredAt, precision, locals.locale)
		})),
		views: views.map((v) => ({
			id: v.id,
			current: v.id === currentView,
			when: eventWhen(v.occurredAt, v.precision ?? 'day', locals.locale)
		})),
		rewind: rewind && { rowId: rewind.rowId, to: rewind.to, restart: rewind.restart },
		minutesSpent: time?.minutes ?? 0,
		lists,
		volumes: await volumeSiblings(db, m),
		seasons,
		// Shared link of someone's entry: the preview shows their card (checked by the card itself)
		by: url.searchParams.get('par')?.slice(0, 30) ?? null
	};
};

/** The user's entry id for a work, null when it is not in their library. */
async function entryOf(userId: string, mediaId: number) {
	const [row] = await db
		.select({ id: libraryEntries.id })
		.from(libraryEntries)
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
	return row?.id ?? null;
}

/** Validates the library form; returns the fields or an error message (in `locale`, shown in the UI). */
function parseEntryForm(form: FormData, ratingScale: number, locale: Locale): EntryPatch | string {
	const m = messages(locale);
	const int = (name: string) => {
		const v = Number(form.get(name) || 0);
		return Number.isInteger(v) && v >= 0 && v <= 1_000_000 ? v : null;
	};
	const date = (name: string) => {
		const v = String(form.get(name) ?? '');
		return v === '' ? null : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
	};
	const text = (name: string) =>
		String(form.get(name) ?? '')
			.trim()
			.slice(0, 5000) || null;

	const status = form.get('status');
	if (!isEntryStatus(status)) return m.errors.invalidStatus;
	// Books set their page and chapter on their own (`place`): absent from the form
	const progress = form.has('progress') ? int('progress') : undefined;
	const progressSecondary = form.has('progressSecondary') ? int('progressSecondary') : undefined;
	// Not a field of the card any more (the history counts it): only when a form sends it
	const repeatCount = form.has('repeatCount') ? int('repeatCount') : undefined;
	if (progress === null || progressSecondary === null || repeatCount === null)
		return m.media.badProgress;

	const rawScore = String(form.get('score') ?? '').replace(',', '.');
	const scoreValue = Number(rawScore);
	if (rawScore !== '' && !(scoreValue >= 0 && scoreValue <= ratingScale))
		return m.media.scoreRange(ratingScale);
	// Books and manga (#85): the field is absent elsewhere, and left empty it falls back to the catalogue
	const override = form.has('totalUnitsOverride') ? int('totalUnitsOverride') : undefined;
	if (override === null) return m.media.badProgress;
	// The completion date has its own picker (`completedDate`, #102)
	const startedOn = date('startedOn');
	if (startedOn === undefined) return m.media.badDate;

	return {
		status,
		...(progress !== undefined && { progress }),
		...(progressSecondary !== undefined && { progressSecondary }),
		...(repeatCount !== undefined && { repeatCount }),
		// 0 stands for "unknown" (a chapter past the table of contents): not the catalogue's again
		...(override !== undefined && {
			totalUnitsOverride: form.get('totalUnitsOverride') === '' ? null : override
		}),
		score: rawScore === '' ? null : fromScale(scoreValue, ratingScale),
		startedOn,
		// Each written in its own place (the actions menu, the rating sheet): only when a form sends it
		...(form.has('notes') && { notes: text('notes') }),
		...(form.has('review') && {
			review: text('review'),
			reviewSpoiler: form.get('reviewSpoiler') === 'on'
		}),
		isFavorite: form.get('isFavorite') === 'on',
		isPrivate: form.get('isPrivate') === 'on',
		// Series only (#140): absent elsewhere, so it never changes there
		...(form.has('notInterestedField') && { notInterested: form.get('notInterested') === 'on' })
	};
}

export const actions: Actions = {
	like: async ({ request, locals, url }) => {
		const form = await request.formData();
		const entryId = Number(form.get('entryId'));
		if (!Number.isInteger(entryId) || entryId <= 0) return fail(400);
		if (!(await likeReview(db, requireUser(locals, url).id, entryId, form.get('like') === 'true')))
			return fail(404);
	},
	toggleList: async ({ params, request, locals, url }) => {
		const form = await request.formData();
		const listId = Number(form.get('listId'));
		if (!Number.isInteger(listId)) return fail(400);
		const mediaId = parseId(params.id, locals.locale);
		const toggle = form.get('has') === 'true' ? removeFromList : addToList;
		await toggle(db, requireUser(locals, url).id, listId, mediaId);
	},
	newList: async ({ params, request, locals, url }) => {
		const input = parseListInput(await request.formData(), locals.locale);
		if (typeof input === 'string') return fail(400, { listError: input });
		const listId = await createList(db, requireUser(locals, url).id, input);
		await addToList(db, requireUser(locals, url).id, listId, parseId(params.id, locals.locale));
	},
	add: async ({ params, request, locals, url }) => {
		const form = await request.formData();
		const status = form.get('status');
		const progress = Number(form.get('progress') ?? 0);
		// Quick add: an optional score out of 100
		const score = Number(form.get('score') || NaN);
		const entryId = await addToLibrary(
			db,
			requireUser(locals, url).id,
			parseId(params.id, locals.locale)
		);
		// Added straight as "in progress" or "completed": the usual rules fill in dates and progress
		if (isEntryStatus(status) && status !== 'planned') {
			const patch: EntryPatch = { status, seenBefore: form.has('before') };
			// "Already seen" on the page or in the quick add, where the date shows and can be changed at once
			if (status === 'completed' && form.has('guessWhen')) {
				const [work] = await db
					.select({ release: media.startDate })
					.from(media)
					.where(eq(media.id, parseId(params.id, locals.locale)));
				if (seenLongAgo(work.release, new Date().toISOString().slice(0, 10)))
					patch.seenBefore = true;
			}
			// Quick add sets where the user is; the rules cap it at the total
			if (status === 'in_progress' && Number.isInteger(progress) && progress > 0)
				patch.progress = Math.min(progress, 1_000_000);
			if (Number.isInteger(score) && score > 0 && score <= 100) patch.score = score;
			await updateEntry(db, requireUser(locals, url).id, entryId, patch);
			// What was assumed, for the quick add's "Watched, no date"
			if (status === 'completed' && form.has('guessWhen'))
				return {
					completed: completionDate(
						patch.seenBefore ? 'unknown' : 'today',
						'',
						new Date().toISOString().slice(0, 10),
						null
					)
				};
		}
	},

	update: async ({ request, locals, url }) => {
		const form = await request.formData();
		const entryId = Number(form.get('entryId'));
		const parsed = parseEntryForm(form, requireUser(locals, url).ratingScale ?? 5, locals.locale);
		if (typeof parsed === 'string') return fail(400, { error: parsed });
		// Only send what changed, so automatic rules (e.g. completing at the last episode) apply
		const ok = await updateEntry(db, requireUser(locals, url).id, entryId, (current) => ({
			...Object.fromEntries(
				Object.entries(parsed).filter(([k, v]) => current[k as keyof typeof current] !== v)
			),
			seenBefore: form.has('before')
		}));
		if (!ok) error(404, messages(locals.locale).errors.entryNotFound);
		return { saved: true };
	},

	// Found by media: the entry id is not needed
	rewatch: async ({ params, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const [entry] = await db
			.select({ id: libraryEntries.id })
			.from(libraryEntries)
			.where(
				and(
					eq(libraryEntries.userId, userId),
					eq(libraryEntries.mediaId, parseId(params.id, locals.locale))
				)
			);
		if (!entry || !(await rewatchEntry(db, userId, entry.id)))
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// The rating asked when a work is finished (#123), found by media like `rewatch`: half stars
	// (1 to 10, i.e. a score out of 100 in steps of 10) and an optional review
	rate: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const halves = Number(form.get('halves'));
		const review = String(form.get('review') ?? '')
			.trim()
			.slice(0, 5000);
		// 0 clears the score (the quick add's stars)
		if (!form.has('halves') || !Number.isInteger(halves) || halves < 0 || halves > 10)
			return fail(400, { error: messages(locals.locale).media.scoreRange(5) });
		const [entry] = await db
			.select({ id: libraryEntries.id })
			.from(libraryEntries)
			.where(
				and(
					eq(libraryEntries.userId, userId),
					eq(libraryEntries.mediaId, parseId(params.id, locals.locale))
				)
			);
		// From the media page (`edit`): the review as written, emptied or not, and its spoiler flag;
		// from the notice after a completion, only a review typed there
		const patch: EntryPatch = form.has('edit')
			? {
					score: halves * 10 || null,
					review: review || null,
					reviewSpoiler: form.get('reviewSpoiler') === 'on'
				}
			: { score: halves * 10 || null, ...(review && { review }) };
		if (!entry || !(await updateEntry(db, userId, entry.id, patch)))
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// When a finished work was watched or read (#102), found by media like `rewatch`
	completedDate: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const [row] = await db
			.select({
				id: libraryEntries.id,
				status: libraryEntries.status,
				completedOn: libraryEntries.completedOn,
				release: media.startDate
			})
			.from(libraryEntries)
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.where(
				and(
					eq(libraryEntries.userId, userId),
					eq(libraryEntries.mediaId, parseId(params.id, locals.locale))
				)
			);
		const notFound = () => error(404, messages(locals.locale).errors.entryNotFound);
		if (!row) notFound();
		const today = new Date().toISOString().slice(0, 10);
		const patch = completionDate(
			String(form.get('choice') ?? ''),
			String(form.get('value') ?? ''),
			today,
			row.release
		);
		if (!patch) return fail(400, { error: messages(locals.locale).media.badDate });
		const view = {
			entryId: row.id,
			mediaId: parseId(params.id, locals.locale),
			status: row.status
		};
		const eventId = Number(form.get('eventId')) || null;
		let ok: boolean | 'duplicate';
		// A viewing before this one: one more completion, dated, the entry stays as it is
		if (form.get('mode') === 'add')
			ok = await updateEntry(
				db,
				userId,
				row.id,
				// "I rewatched it": the latest viewing becomes the current one, an older one goes before it
				row.status === 'completed' &&
					patch.completedOn !== null &&
					(row.completedOn === null || patch.completedOn >= row.completedOn)
					? { rewatched: patch }
					: { pastView: patch },
				{ today }
			);
		else if (eventId && !(await isCurrentView(db, userId, view, eventId)))
			ok = await redateView(db, userId, view, eventId, patch, today);
		else
			ok = row.status === 'completed' && (await updateEntry(db, userId, row.id, patch, { today }));
		if (!ok) notFound();
		return { completed: patch };
	},

	// A past viewing logged by mistake (#102); the current run's completion stays
	removeView: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const eventId = Number((await request.formData()).get('eventId'));
		const mediaId = parseId(params.id, locals.locale);
		const [row] = await db
			.select({ id: libraryEntries.id, status: libraryEntries.status })
			.from(libraryEntries)
			.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
		if (
			!Number.isInteger(eventId) ||
			!row ||
			!(await removeView(db, userId, { entryId: row.id, mediaId, status: row.status }, eventId))
		)
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// A book tracked by page or by chapter (#167), its progress carried over
	bookUnit: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const unit = form.get('unit');
		const chapters = Number(form.get('chapters') || 0);
		if (!isBookUnit(unit) || !Number.isInteger(chapters) || chapters < 0 || chapters > 10_000)
			return fail(400);
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		if (!entryId || !(await setBookUnit(db, userId, entryId, unit, chapters || null)))
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// The edition read (#168), picked among the work's (from the cached list, never the client's
	// copy); an empty key goes back to the work
	edition: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const key = String(form.get('key') ?? '');
		// The copy scanned: its edition, when it is one of the work's
		const isbn = isbn13(String(form.get('isbn') ?? ''));
		const mediaId = parseId(params.id, locals.locale);
		const entryId = await entryOf(userId, mediaId);
		if (!entryId) error(404, messages(locals.locale).errors.entryNotFound);
		let edition: BookEdition | null = null;
		if (key || isbn) {
			const editions = await bookEditions(await getBoss(), mediaId).catch(() => null);
			edition = editions?.find((e) => (key ? e.key === key : isbn13(e.isbn) === isbn)) ?? null;
			if (!edition) return fail(400);
		}
		if (!(await setEdition(db, userId, entryId, edition)))
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// The page or the chapter reached, whichever the reader gives
	place: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const unit = form.get('unit');
		const n = Number(form.get('progress'));
		if (!isBookUnit(unit) || !Number.isInteger(n) || n < 0 || n > 1_000_000) return fail(400);
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		const change = entryId && (await setBookPlace(db, userId, entryId, unit, n));
		if (!change) error(404, messages(locals.locale).errors.entryNotFound);
		return { completed: change.completed, score: change.score, undo: change.undo };
	},

	// "I finished the book", from the chapters
	finish: async ({ params, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		const change =
			entryId && (await changeEntry(db, userId, entryId, { status: 'completed' }, true));
		if (!change) error(404, messages(locals.locale).errors.entryNotFound);
		return { completed: change.completed, score: change.score, undo: change.undo };
	},

	// Where the reader says a chapter ends, when no table of contents does
	mark: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const op = MARK_OPS.find((o) => o === form.get('op'));
		const [n, page] = [Number(form.get('n')), Number(form.get('page'))];
		const valid = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max;
		if (!op || !valid(n, 10_000) || !valid(page, 1_000_000)) return fail(400);
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		const change = entryId && (await markBook(db, userId, entryId, op, n, page));
		if (!change) error(404, messages(locals.locale).errors.entryNotFound);
		return { completed: change.completed, score: change.score, undo: change.undo };
	},

	// The last change of page or chapter taken back, a few seconds after it
	unplace: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		let undo: ReturnType<typeof parsePlaceUndo> = null;
		try {
			undo = parsePlaceUndo(JSON.parse(String((await request.formData()).get('undo'))));
		} catch {
			// Refused below
		}
		if (!undo) return fail(400);
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		if (!entryId || !(await undoPlace(db, userId, entryId, undo)))
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// The chapters read in the reader's EPUB (the file stays on their device); none: the work's again
	chapters: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const raw = String((await request.formData()).get('toc') ?? '');
		let toc: ReturnType<typeof parseChapters> = null;
		if (raw) {
			try {
				toc = parseChapters(JSON.parse(raw));
			} catch {
				// Refused below
			}
			if (!toc) return fail(400);
		}
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		if (!entryId || !(await setChapters(db, userId, entryId, toc)))
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// The reader's own photo of their copy, shown instead of any cover
	cover: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		if (!entryId) error(404, messages(locals.locale).errors.entryNotFound);
		const file = (await request.formData()).get('cover');
		if (!(file instanceof File) || !file.size) return fail(400);
		const result = await saveCover(db, userId, entryId, new Uint8Array(await file.arrayBuffer()));
		const m = messages(locals.locale).settings;
		if (result === 'invalid') return fail(400, { coverError: m.badImage });
		if (result === 'too_large') return fail(400, { coverError: m.heavyImage });
		if (result === 'not_found') error(404, messages(locals.locale).errors.entryNotFound);
	},
	removeCover: async ({ params, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const entryId = await entryOf(userId, parseId(params.id, locals.locale));
		if (!entryId || !(await removeCover(db, userId, entryId)))
			error(404, messages(locals.locale).errors.entryNotFound);
	},

	// Journal rows deleted by the member (#164): the events only, the entry stays as it is
	forgetEvent: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const ids = String((await request.formData()).get('ids') ?? '')
			.split(',')
			.map(Number);
		if (!ids.length || ids.length > 500 || !ids.every((n) => Number.isInteger(n) && n > 0))
			return fail(400);
		if (!(await deleteEvents(db, userId, parseId(params.id, locals.locale), ids)))
			error(404, messages(locals.locale).errors.eventNotFound);
	},

	// The latest progress row deleted with the progress it made (#164)
	rewindEvent: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const rowId = Number((await request.formData()).get('rowId'));
		if (!Number.isInteger(rowId) || rowId <= 0) return fail(400);
		if (!(await rewindJournal(db, userId, parseId(params.id, locals.locale), rowId)))
			error(404, messages(locals.locale).errors.eventNotFound);
	},

	clearJournal: async ({ params, locals, url }) => {
		const userId = requireUser(locals, url).id;
		await clearJournal(db, userId, parseId(params.id, locals.locale));
	},

	episode: async ({ params, request, locals, url }) => {
		const form = await request.formData();
		const episodeId = Number(form.get('episodeId'));
		if (!Number.isInteger(episodeId)) return fail(400);
		const userId = requireUser(locals, url).id;
		const mediaId = parseId(params.id, locals.locale);
		const seen = form.get('seen') === 'true';
		if (!(await markEpisode(db, userId, mediaId, episodeId, seen, form.has('before'))))
			error(404, messages(locals.locale).errors.episodeNotFound);
		// Seen: the episode to rate (#123), unless rated already
		return {
			episode: seen
				? await episodeToRate(db, userId, mediaId, { id: episodeId }, locals.locale)
				: null
		};
	},

	season: async ({ params, request, locals, url }) => {
		const form = await request.formData();
		const seasonId = Number(form.get('seasonId'));
		if (!Number.isInteger(seasonId)) return fail(400);
		const userId = requireUser(locals, url).id;
		const mediaId = parseId(params.id, locals.locale);
		if (!(await markSeason(db, userId, mediaId, seasonId, form.has('before'))))
			error(404, messages(locals.locale).errors.seasonNotFound);
	},

	remove: async ({ request, locals, url }) => {
		const entryId = Number((await request.formData()).get('entryId'));
		await removeEntry(db, requireUser(locals, url).id, entryId);
	}
};
