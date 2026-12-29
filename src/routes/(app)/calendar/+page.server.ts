import { error, fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import {
	currentMonth,
	describeAirDate,
	episodeLabel,
	monthGrid,
	monthLabel,
	monthRange,
	popularUpcoming,
	shiftMonth,
	startOfToday,
	upcomingEpisodes
} from '#lib/server/calendar.ts';
import { episodeToRate } from '#lib/server/episodes.ts';
import { changeEntry } from '#lib/server/library.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

const DAYS = 30;
const PUBLIC_DAYS = 7;
const LATE_DAYS = 7;

type Followed = Awaited<ReturnType<typeof upcomingEpisodes>>[number];
type Row = Omit<Followed, 'progress' | 'entryId' | 'status' | 'runtimeMinutes'> &
	Partial<Pick<Followed, 'progress' | 'entryId' | 'status'>>;

function toItem(r: Row, locale: Locale) {
	const { dayKey, day, time } = describeAirDate(r.airDate!, locale);
	return {
		dayKey,
		day,
		key: `${r.mediaId}:${r.seasonNumber}:${r.number}`,
		time,
		episode: episodeLabel(r, locale),
		episodeTitle: r.title,
		mediaId: r.mediaId,
		mediaTitle: r.mediaTitle,
		type: r.type,
		posterUrl: r.posterUrl,
		/** Out already and in the viewer's library: "Seen" is offered, or it is seen. */
		mark:
			r.entryId && r.airDate! <= new Date() && (r.type === 'movie' || r.absoluteNumber)
				? {
						entryId: r.entryId,
						/** Episodes: the counter it brings the work to; a movie is completed. */
						to: r.type === 'movie' ? null : r.absoluteNumber,
						progress: r.progress ?? 0,
						seen: r.type !== 'movie' && r.absoluteNumber! <= (r.progress ?? 0)
					}
				: null
	};
}
type Item = ReturnType<typeof toItem>;

/** The last seven days' releases not seen yet, one row per work: its last one, and how many. */
function lateItems(rows: Followed[], locale: Locale) {
	const works = new Map<number, { first: Item; last: Item; count: number }>();
	for (const r of rows) {
		// A series only planned is not late; one far behind is caught up on its page
		if (r.type !== 'movie' && r.status === 'planned') continue;
		const item = toItem(r, locale);
		if (!item.mark || item.mark.seen) continue;
		const work = works.get(r.mediaId);
		if (work) Object.assign(work, { last: item, count: work.count + 1 });
		else works.set(r.mediaId, { first: item, last: item, count: 1 });
	}
	return [...works.values()].map(({ first, last, count }) => ({
		...last,
		episode:
			count > 1 ? messages(locale).home.episodeRange(first.episode, last.episode) : last.episode,
		episodeTitle: count > 1 ? null : last.episodeTitle
	}));
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const { locale } = locals;
	const today = describeAirDate(new Date(), locale).dayKey;
	const item = (r: Row) => toItem(r, locale);
	const byDay = (items: ReturnType<typeof toItem>[]) => {
		const days: { key: string; label: string; items: ReturnType<typeof toItem>[] }[] = [];
		for (const i of items) {
			if (days.at(-1)?.key !== i.dayKey) days.push({ key: i.dayKey, label: i.day, items: [] });
			days.at(-1)!.items.push(i);
		}
		return days;
	};

	// Signed out (#182): this week's episodes of the works most followed on Vulu
	if (!locals.user) {
		const from = startOfToday();
		const to = new Date(from.getTime() + PUBLIC_DAYS * 24 * 3600 * 1000);
		const items = (await popularUpcoming(db, from, to)).map(item);
		return {
			view: 'list' as const,
			signedOut: true,
			today,
			late: [],
			days: byDay(items),
			horizon: PUBLIC_DAYS
		};
	}

	if (url.searchParams.get('view') === 'month') {
		const param = url.searchParams.get('month');
		const month = param && /^\d{4}-(0[1-9]|1[0-2])$/.test(param) ? param : currentMonth();
		const { from, to } = monthRange(month);
		const items = (await upcomingEpisodes(db, requireUser(locals, url).id, from, to)).map(item);
		return {
			view: 'month' as const,
			today,
			month,
			title: monthLabel(month, locale),
			prev: shiftMonth(month, -1),
			next: shiftMonth(month, 1),
			isCurrent: month === currentMonth(),
			cells: monthGrid(month, locale).map((c) => ({
				...c,
				items: c.inMonth ? items.filter((i) => i.dayKey === c.key) : []
			}))
		};
	}

	const from = startOfToday();
	const to = new Date(from.getTime() + DAYS * 24 * 3600 * 1000);
	const userId = requireUser(locals, url).id;
	const weekAgo = new Date(from.getTime() - LATE_DAYS * 24 * 3600 * 1000);
	const [items, late] = await Promise.all([
		upcomingEpisodes(db, userId, from, to).then((rows) => rows.map(item)),
		upcomingEpisodes(db, userId, weekAgo, from).then((rows) => lateItems(rows, locale))
	]);
	return {
		view: 'list' as const,
		signedOut: false,
		today,
		late,
		days: byDay(items),
		horizon: DAYS
	};
};

export const actions: Actions = {
	/** "Seen" on a release out: an episode moves the progress up to it, a movie is completed. */
	seen: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const to = Number(form.get('to'));
		if (!Number.isInteger(to) || to < 0) return fail(400);
		const seenBefore = form.has('before');
		const change = await changeEntry(
			db,
			userId,
			Number(form.get('entryId')),
			(e) =>
				to
					? { progress: Math.max(e.progress, to), seenBefore }
					: { status: 'completed' as const, seenBefore },
			true
		);
		if (!change) error(404, messages(locals.locale).errors.entryNotFound);
		const { completed, score, mediaId, progress, undo } = change;
		const episode =
			completed || !to
				? null
				: await episodeToRate(db, userId, mediaId, { absolute: progress }, locals.locale);
		return { completed, score, episode, undo };
	}
};
