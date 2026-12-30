import { error, fail } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import {
	pickReading,
	pickTonight,
	readingCandidates,
	TONIGHT_PICKS,
	TONIGHT_MINUTES,
	tonightCandidates,
	type TonightPick
} from '#lib/server/tonight.ts';
import { ANONYMOUS_ID, requireUser } from '#lib/server/guard.ts';
import {
	describeAirDate,
	episodeLabel,
	startOfToday,
	upcomingEpisodes
} from '#lib/server/calendar.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { isEntryStatus, MEDIA_TYPES, type MediaType } from '#lib/labels.ts';
import {
	comingSoon,
	popularOnVulu,
	recommendations,
	trending,
	type DiscoverItem
} from '#lib/server/discover.ts';
import { episodeToRate, nextEpisodes, seasonRanges, withSeasons } from '#lib/server/episodes.ts';
import { seasonAt, type SeasonRange } from '#lib/seasons.ts';
import {
	changeStatus,
	countByStatus,
	incrementProgress,
	listEntries,
	setNotInterested,
	setProgress
} from '#lib/server/library.ts';
import { latestImport } from '#lib/server/imports/match.ts';
import { bookChapters } from '#lib/server/books.ts';
import { feed, feedView } from '#lib/server/social.ts';
import { popularLists } from '#lib/server/lists.ts';
import { firstChoice, TONIGHT_SHOWN } from '#lib/tonight.ts';
import { becauseYouLiked, continueSaga, plannedShelf, SHELF_MIN } from '#lib/server/suggestions.ts';
import {
	daysToRelease,
	RECAP_BANNER_END,
	RECAP_YEAR,
	hasRecap,
	recapOpen,
	releaseLabel
} from '#lib/server/recap.ts';
import type { Actions, PageServerLoad } from './$types';

const WEEK = 7 * 24 * 3600 * 1000;

const countdown = (days: number, locale: Locale) => {
	const m = messages(locale).home;
	return days <= 0 ? m.today : days === 1 ? m.tomorrow : m.inDays(Math.round(days));
};

/**
 * Series: the season of the first episode coming out, with what was seen of it and the release
 * as a segment of that season (for the progress bar).
 */
function weekSeason(ranges: SeasonRange[], release: [number, number], progress: number) {
	const at = seasonAt(ranges, release[0], progress);
	if (!at) return null;
	const n = (absolute: number) => Math.min(at.count, absolute - at.first + 1);
	return {
		number: at.season,
		seen: at.seen,
		count: at.count,
		release: [n(release[0]), n(release[1])] as [number, number]
	};
}

/** One tile per work and day: a season dropped at once shows as "S3E1 to S3E4", not four tiles. */
function groupWeek(
	{
		rows,
		ranges
	}: {
		rows: Awaited<ReturnType<typeof upcomingEpisodes>>;
		ranges: Awaited<ReturnType<typeof seasonRanges>>;
	},
	locale: Locale
) {
	const tiles = new Map<
		string,
		{
			key: string;
			weekday: string;
			dayNumber: string;
			time: string | null;
			episodes: string[];
			/** First and last airing episode, counted across seasons (for the progress bar). */
			release: [number, number];
			mediaId: number;
			mediaTitle: string;
			type: MediaType;
			posterUrl: string | null;
			progress: number;
			totalUnits: number | null;
		}
	>();
	const today = Date.parse(describeAirDate(new Date(), locale).dayKey);
	for (const r of rows) {
		const { dayKey, weekday, dayNumber, time } = describeAirDate(r.airDate!, locale);
		const key = `${r.mediaId}:${dayKey}`;
		const tile = tiles.get(key);
		const n = r.absoluteNumber ?? r.number;
		if (tile) {
			tile.episodes.push(episodeLabel(r, locale));
			tile.release = [Math.min(tile.release[0], n), Math.max(tile.release[1], n)];
		} else
			tiles.set(key, {
				key,
				weekday,
				dayNumber,
				time,
				episodes: [episodeLabel(r, locale)],
				release: [n, n],
				mediaId: r.mediaId,
				mediaTitle: r.mediaTitle,
				type: r.type,
				posterUrl: r.posterUrl,
				progress: r.progress,
				totalUnits: r.totalUnits
			});
	}
	return [...tiles.values()].map(({ episodes, ...t }) => ({
		...t,
		season: weekSeason(ranges.get(t.mediaId) ?? [], t.release, t.progress),
		episode:
			episodes.length > 1
				? messages(locale).home.episodeRange(episodes[0], episodes.at(-1)!)
				: episodes[0],
		count: episodes.length,
		countdown: countdown((Date.parse(t.key.split(':')[1]) - today) / 86_400_000, locale)
	}));
}

type Picks = Record<number, TonightPick[]>;
/** "Tonight" for each time choice, to watch and to read; a side is null when it has nothing. */
async function tonightPicks(userId: string) {
	const [watch, read] = await Promise.all([
		tonightCandidates(db, userId),
		readingCandidates(db, userId)
	]);
	const each = (pick: (minutes: number) => TonightPick[]): Picks | null => {
		const picks = Object.fromEntries(TONIGHT_MINUTES.map((n) => [n, pick(n)]));
		return Object.values(picks).some((p) => p.length) ? picks : null;
	};
	const sides = {
		watch: each((n) => pickTonight(watch, n, TONIGHT_PICKS)),
		read: each((n) => pickReading(read, n))
	};
	return sides.watch || sides.read ? sides : null;
}

/** The planned shelf without the works "Tonight" opens on, just above. */
function restOfPlanned<T extends { mediaId: number }>(
	planned: T[],
	tonight: Awaited<ReturnType<typeof tonightPicks>>
) {
	const picks = tonight?.watch ?? tonight?.read;
	const shown = new Set(picks?.[firstChoice(picks)].slice(0, TONIGHT_SHOWN).map((p) => p.mediaId));
	const rest = planned.filter((p) => !shown.has(p.mediaId));
	return rest.length >= SHELF_MIN ? rest : [];
}

export const load: PageServerLoad = async ({ locals }) => {
	// Signed-out visitors only get the discovery shelves
	const userId = locals.user?.id;
	const from = startOfToday();
	const [entries, upcoming, friends, popular, lists, tonight, planned, importJob] =
		await Promise.all([
			userId
				? listEntries(db, userId, { status: 'in_progress', notInterested: false })
						.then((r) => withSeasons(db, r, locals.locale))
						.then(async (rows) => {
							// Books by page name the chapter they are in
							const pages = rows.filter((e) => e.type === 'book' && e.bookUnit !== 'chapters');
							const ids = pages.map((e) => e.id);
							const [byEntry, next] = await Promise.all([
								bookChapters(db, userId, ids, locals.locale),
								nextEpisodes(
									db,
									rows.filter((e) => e.type === 'tv' || e.type === 'anime'),
									locals.locale
								)
							]);
							return rows.map((e) => ({
								...e,
								book: byEntry.get(e.id) ?? null,
								next: next.get(e.mediaId) ?? null
							}));
						})
				: [],
			userId
				? upcomingEpisodes(db, userId, from, new Date(from.getTime() + WEEK)).then(
						async (rows) => ({
							rows,
							ranges: await seasonRanges(
								db,
								rows.map((r) => r.mediaId)
							)
						})
					)
				: { rows: [], ranges: new Map() },
			userId ? feed(db, { viewerId: userId, limit: 12 }) : { items: [] },
			popularOnVulu(db, userId ?? ANONYMOUS_ID),
			popularLists(db),
			// "Tonight" (#134): the picks for each time choice, from one read of the library
			userId ? tonightPicks(userId) : null,
			userId ? plannedShelf(db, userId, locals.locale) : [],
			userId ? latestImport(db, userId) : null
		]);
	// Streamed: provider lists come from the worker (cached a day) and never block the page
	const quiet = <T>(p: Promise<T>) =>
		p.catch((err) => {
			console.error('[home] provider discovery unavailable', err);
			return null;
		});
	const boss = getBoss();
	const now = new Date();
	// Nothing in progress (#177): a member with a library gets one line, not the welcome card
	const counts = userId ? await countByStatus(db, userId) : {};
	return {
		importJob,
		libraryCount: Object.values(counts).reduce((a, b) => a + b, 0),
		plannedCount: counts.planned ?? 0,
		// Teaser until the release, then a link to one's recap, until the banner's end date
		recap:
			userId && now < RECAP_BANNER_END && (await hasRecap(db, userId))
				? {
						year: RECAP_YEAR,
						open: recapOpen(now),
						days: daysToRelease(now),
						release: releaseLabel(locals.locale)
					}
				: null,
		friends: feedView(friends.items, locals.locale).slice(0, 8),
		popular,
		lists: lists.map((l) => ({ ...l, owner: l.displayName || l.username })),
		// One promise per type, each streamed on its own: the shown type does not wait for the others
		trending: Object.fromEntries(
			MEDIA_TYPES.map((type) => [type, quiet(boss.then((b) => trending(db, b, type)))])
		) as Record<(typeof MEDIA_TYPES)[number], Promise<DiscoverItem[] | null>>,
		discoveries: userId ? recommendations(db, boss, userId).map(quiet) : [],
		// #176: one liked work's recommendations, and what follows finished works
		because: userId
			? quiet(boss.then((b) => becauseYouLiked(db, b, userId)))
			: Promise.resolve(null),
		saga: userId ? continueSaga(db, boss, userId).map(quiet) : [],
		planned: restOfPlanned(planned, tonight),
		// #166: signed out, the providers' popular upcoming works only
		comingSoon: comingSoon(db, boss, userId ?? null, locals.locale).map(quiet),

		// Ready to watch first (#124): episodes out past the progress; the most recent after that
		entries: entries
			.map((e, i) => ({ e, i, ready: e.aired > e.progress }))
			.sort((a, b) => Number(b.ready) - Number(a.ready) || a.i - b.i)
			.map(({ e }) => e),
		week: groupWeek(upcoming, locals.locale),
		tonight
	};
};

export const actions: Actions = {
	increment: async ({ request, locals, url }) => {
		const entryId = Number((await request.formData()).get('entryId'));
		const userId = requireUser(locals, url).id;
		const change = await incrementProgress(db, userId, entryId);
		if (!change) error(404, messages(locals.locale).errors.entryNotFound);
		const { completed, score, mediaId, progress, undo } = change;
		// The episode just seen, to rate (#123); a finished work is rated instead
		const episode = completed
			? null
			: await episodeToRate(db, userId, mediaId, { absolute: progress }, locals.locale);
		return { completed, score, episode, undo };
	},
	// "Page reached" sheet of a "Reprendre" card (#138)
	progress: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const progress = Number(form.get('progress'));
		const m = messages(locals.locale).errors;
		if (!Number.isInteger(progress) || progress < 0 || progress > 1_000_000)
			return fail(400, { message: m.invalidProgress });
		const change = await setProgress(
			db,
			userId,
			Number(form.get('entryId')),
			progress,
			form.has('before')
		);
		if (!change) error(404, m.entryNotFound);
		return change;
	},
	// Long press menu on a "Reprendre" card: "Not interested any more" (#140)
	mute: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const ok = await setNotInterested(db, userId, Number(form.get('entryId')), true);
		if (!ok) error(404, messages(locals.locale).errors.entryNotFound);
	},
	// Long press menu on a "Reprendre" card
	status: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const status = form.get('status');
		const m = messages(locals.locale).errors;
		if (!isEntryStatus(status)) return fail(400, { message: m.invalidStatus });
		const change = await changeStatus(
			db,
			userId,
			Number(form.get('entryId')),
			status,
			form.has('before')
		);
		if (!change) error(404, m.entryNotFound);
		return change;
	}
};
