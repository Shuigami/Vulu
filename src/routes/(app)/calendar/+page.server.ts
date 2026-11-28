import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import {
	currentMonth,
	describeAirDate,
	episodeLabel,
	monthGrid,
	monthLabel,
	monthRange,
	shiftMonth,
	startOfToday,
	upcomingEpisodes
} from '#lib/server/calendar.ts';
import type { Locale } from '#lib/i18n/index.ts';
import type { PageServerLoad } from './$types';

const DAYS = 30;

type Row = Awaited<ReturnType<typeof upcomingEpisodes>>[number];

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
		posterUrl: r.posterUrl
	};
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const { locale } = locals;
	const today = describeAirDate(new Date(), locale).dayKey;
	const item = (r: Row) => toItem(r, locale);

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
	const days: { key: string; label: string; items: ReturnType<typeof toItem>[] }[] = [];
	for (const i of (await upcomingEpisodes(db, requireUser(locals, url).id, from, to)).map(item)) {
		if (days.at(-1)?.key !== i.dayKey) days.push({ key: i.dayKey, label: i.day, items: [] });
		days.at(-1)!.items.push(i);
	}
	return { view: 'list' as const, today, days, horizon: DAYS };
};
