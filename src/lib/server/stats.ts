// The stats page (#103): totals, calendars and charts from the journal (activity_events), filtered
// by media type and period. Days, weeks and hours are Paris time (TIMEZONE), like the calendar.
import { titleSql } from './titles';
import { and, desc, eq, gte, inArray, isNotNull, lt, ne, sql, type SQL } from 'drizzle-orm';
import { MEDIA_TYPES, type MediaType } from '../labels';
import { currentMonth, shiftMonth, startOfToday, TIMEZONE } from './calendar';
import type { Db } from './db';
import { activityEvents, episodes, libraryEntries, media, seasons } from './db/schema';
import { entryPosterSql, mediaGenreNames } from './library';

/** A period: the last 4 weeks, the last 12 months, a calendar year, or everything. */
export type Period = '4w' | '12m' | 'all' | number;
export type StatsFilters = { types: MediaType[]; period: Period; month: string | null };

/**
 * The period the page opens on: the last 12 months, or everything while more than half of the
 * finished works have no date, which 12 months would leave out without a word.
 */
export const defaultPeriod = (n: { undated: number; finished: number }): '12m' | 'all' =>
	n.undated * 2 > n.finished ? 'all' : '12m';

/** Filters from the URL (`?type=anime&type=manga&period=2026&mois=2026-03`). */
export function parseFilters(
	params: URLSearchParams,
	now = new Date(),
	fallback: Period = '12m'
): StatsFilters {
	const asked = params.getAll('type');
	const p = params.get('period');
	const year = Number(p);
	const thisYear = Number(currentMonth(now).slice(0, 4));
	const period: Period =
		p === '4w' || p === '12m' || p === 'all'
			? p
			: Number.isInteger(year) && year >= 1900 && year <= thisYear
				? year
				: fallback;
	const month = params.get('mois');
	return {
		types: MEDIA_TYPES.filter((t) => asked.includes(t)),
		period,
		month: month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : null
	};
}

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE });
/** "2026-11-10", the day in TIMEZONE. */
export const dayKey = (d: Date) => dayKeyFormat.format(d);
/** The day key moved by `n` days. */
export const addDays = (key: string, n: number) =>
	new Date(Date.parse(`${key}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Local midnight (TIMEZONE) starting the day, as an instant. */
const midnight = (key: string) => startOfToday(new Date(`${key}T12:00:00Z`));

/** First and last day (inclusive) of the period; `from` is null for all time. */
export function periodDays(period: Period, now = new Date()) {
	const today = dayKey(now);
	if (period === '4w') return { from: addDays(today, -27), to: today };
	if (period === '12m') return { from: `${shiftMonth(today.slice(0, 7), -11)}-01`, to: today };
	if (period === 'all') return { from: null, to: today };
	return { from: `${period}-01-01`, to: `${period}-12-31` };
}

/** Monday of the day's week. */
export const weekOf = (key: string) => {
	const dow = (new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7;
	return addDays(key, -dow);
};

/** Longest run of consecutive days, and the run ending today (or yesterday, not broken yet). */
export function streaks(days: string[], today: string) {
	const set = new Set(days);
	let longest = 0;
	for (const d of set) {
		if (set.has(addDays(d, -1))) continue; // not the start of a run
		let n = 1;
		while (set.has(addDays(d, n))) n++;
		longest = Math.max(longest, n);
	}
	let current = 0;
	let d = set.has(today) ? today : addDays(today, -1);
	while (set.has(d)) {
		current++;
		d = addDays(d, -1);
	}
	return { longest, current };
}

const zeros = () => Object.fromEntries(MEDIA_TYPES.map((t) => [t, 0])) as Record<MediaType, number>;
const UNIT_KINDS = ['episode', 'chapter', 'pages'] as const;
const local = sql`(${activityEvents.occurredAt} at time zone ${TIMEZONE})`;

export async function userStats(
	db: Db,
	userId: string,
	filters: StatsFilters = { types: [], period: '12m', month: null },
	now = new Date()
) {
	const today = dayKey(now);
	const range = periodDays(filters.period, now);
	const ofType = filters.types.length ? inArray(media.type, filters.types) : undefined;
	const inRange = and(
		range.from ? gte(activityEvents.occurredAt, midnight(range.from)) : undefined,
		lt(activityEvents.occurredAt, midnight(addDays(range.to, 1)))
	);
	// Undated imports carry the import's moment, exactly the entry's created_at (imports/run.ts)
	const undatedImport = sql`(${activityEvents.source} = 'import' and ${activityEvents.occurredAt} = ${libraryEntries.createdAt}) is not true`;
	// Totals of a period leave out what has no real date in it; all time keeps everything
	const inPeriod =
		filters.period === 'all'
			? undefined
			: and(inRange, sql`${activityEvents.precision} is distinct from 'unknown'`, undatedImport);
	// Days, weeks and hours: events of that very day. Imports are left out: they put a whole
	// progress on one date (the last day seen), at best
	const exact = and(
		inRange,
		ne(activityEvents.source, 'import'),
		sql`(${activityEvents.precision} is null or ${activityEvents.precision} = 'day')`
	);
	// Months: also completions dated to the month (#102), not undated imports
	const monthly = and(
		inRange,
		sql`(${activityEvents.precision} is null or ${activityEvents.precision} in ('day', 'month'))`,
		undatedImport
	);
	const events = (where: SQL | undefined) => and(eq(activityEvents.userId, userId), ofType, where);
	const entryJoin = and(
		eq(libraryEntries.userId, activityEvents.userId),
		eq(libraryEntries.mediaId, activityEvents.mediaId)
	);
	const month =
		filters.month ??
		(range.to.slice(0, 7) > currentMonth(now) ? currentMonth(now) : range.to.slice(0, 7));
	const monthFrom = midnight(`${month}-01`);
	const monthTo = midnight(`${shiftMonth(month, 1)}-01`);
	const unitAmount = sql<number>`coalesce(sum(${activityEvents.amount}) filter (where ${inArray(activityEvents.kind, [...UNIT_KINDS])}), 0)::int`;

	const [totals, daily, completions, habits, scores, topGenres, monthEvents, [first]] =
		await Promise.all([
			db
				.select({
					type: media.type,
					kind: activityEvents.kind,
					count: sql<number>`count(*)::int`,
					amount: sql<number>`coalesce(sum(${activityEvents.amount}), 0)::int`,
					minutes: sql<number>`coalesce(sum(${activityEvents.minutes}), 0)::int`
				})
				.from(activityEvents)
				.innerJoin(media, eq(media.id, activityEvents.mediaId))
				.leftJoin(libraryEntries, entryJoin)
				.where(events(inPeriod))
				.groupBy(media.type, activityEvents.kind),
			db
				.select({
					day: sql<string>`to_char(${local}, 'YYYY-MM-DD')`,
					type: media.type,
					minutes: sql<number>`coalesce(sum(${activityEvents.minutes}), 0)::int`,
					units: unitAmount,
					count: sql<number>`count(*) filter (where ${activityEvents.kind} <> 'rated')::int`
				})
				.from(activityEvents)
				.innerJoin(media, eq(media.id, activityEvents.mediaId))
				.where(events(exact))
				// By position: the bound timezone makes the day a different expression in GROUP BY
				.groupBy(sql`1`, media.type),
			db
				.select({
					month: sql<string>`to_char(${local}, 'YYYY-MM')`,
					type: media.type,
					count: sql<number>`count(*)::int`
				})
				.from(activityEvents)
				.innerJoin(media, eq(media.id, activityEvents.mediaId))
				.leftJoin(libraryEntries, entryJoin)
				.where(events(and(eq(activityEvents.kind, 'completed'), monthly)))
				.groupBy(sql`1`, media.type),
			db
				.select({
					dow: sql<number>`extract(isodow from ${local})::int`,
					hour: sql<number>`extract(hour from ${local})::int`,
					count: sql<number>`count(*)::int`
				})
				.from(activityEvents)
				.innerJoin(media, eq(media.id, activityEvents.mediaId))
				.where(events(and(exact, ne(activityEvents.kind, 'rated'))))
				.groupBy(sql`1`, sql`2`),
			// Current scores; for a period, of the entries rated during it
			db
				.select({ score: libraryEntries.score, count: sql<number>`count(*)::int` })
				.from(libraryEntries)
				.innerJoin(media, eq(media.id, libraryEntries.mediaId))
				.where(
					and(
						eq(libraryEntries.userId, userId),
						ofType,
						isNotNull(libraryEntries.score),
						filters.period === 'all'
							? undefined
							: sql`exists (select 1 from ${activityEvents} where ${activityEvents.userId} = ${userId} and ${activityEvents.mediaId} = ${libraryEntries.mediaId} and ${activityEvents.kind} = 'rated' and ${inRange})`
					)
				)
				.groupBy(libraryEntries.score),
			db
				.select({ name: sql<string>`g.name`, count: sql<number>`count(distinct ${media.id})::int` })
				.from(activityEvents)
				.innerJoin(media, eq(media.id, activityEvents.mediaId))
				.innerJoin(mediaGenreNames, sql`true`)
				.leftJoin(libraryEntries, entryJoin)
				.where(events(inPeriod))
				.groupBy(sql`1`)
				.orderBy(desc(sql`2`), sql`1`)
				.limit(8),
			// The month calendar: what was watched or read each day
			db
				.select({
					day: sql<string>`to_char(${local}, 'YYYY-MM-DD')`,
					time: sql<string>`to_char(${local}, 'HH24:MI')`,
					mediaId: media.id,
					title: titleSql(),
					posterUrl: entryPosterSql,
					type: media.type,
					kind: activityEvents.kind,
					amount: activityEvents.amount,
					minutes: activityEvents.minutes,
					seasonNumber: seasons.number,
					episodeNumber: episodes.number
				})
				.from(activityEvents)
				.innerJoin(media, eq(media.id, activityEvents.mediaId))
				.leftJoin(libraryEntries, entryJoin)
				.leftJoin(episodes, eq(episodes.id, activityEvents.episodeId))
				.leftJoin(seasons, eq(seasons.id, episodes.seasonId))
				.where(
					and(
						eq(activityEvents.userId, userId),
						ofType,
						ne(activityEvents.source, 'import'),
						sql`(${activityEvents.precision} is null or ${activityEvents.precision} = 'day')`,
						gte(activityEvents.occurredAt, monthFrom),
						lt(activityEvents.occurredAt, monthTo)
					)
				)
				.orderBy(activityEvents.occurredAt)
				.limit(1000),
			db
				.select({ day: sql<string | null>`to_char(min(${local}), 'YYYY-MM-DD')` })
				.from(activityEvents)
				.where(eq(activityEvents.userId, userId))
		]);

	const minutes = zeros();
	const completed = zeros();
	const units = { episode: 0, chapter: 0, pages: 0 };
	for (const r of totals) {
		minutes[r.type] += r.minutes;
		if (r.kind === 'completed') completed[r.type] += r.count;
		if (r.kind === 'episode' || r.kind === 'chapter' || r.kind === 'pages')
			units[r.kind] += r.amount;
	}

	// Days with activity (heatmap, streaks), then weeks and months of them
	const days = new Map<string, { minutes: number; units: number; count: number }>();
	const weeks = new Map<
		string,
		{ minutes: Record<MediaType, number>; units: Record<MediaType, number> }
	>();
	const months = new Map<
		string,
		{ completed: Record<MediaType, number>; minutes: Record<MediaType, number> }
	>();
	const monthRow = (m: string) => {
		let row = months.get(m);
		if (!row) months.set(m, (row = { completed: zeros(), minutes: zeros() }));
		return row;
	};
	for (const r of daily) {
		const d = days.get(r.day) ?? { minutes: 0, units: 0, count: 0 };
		d.minutes += r.minutes;
		d.units += r.units;
		d.count += r.count;
		days.set(r.day, d);
		const w = weekOf(r.day);
		let week = weeks.get(w);
		if (!week) weeks.set(w, (week = { minutes: zeros(), units: zeros() }));
		week.minutes[r.type] += r.minutes;
		week.units[r.type] += r.units;
		monthRow(r.day.slice(0, 7)).minutes[r.type] += r.minutes;
	}
	for (const r of completions) monthRow(r.month).completed[r.type] += r.count;

	// The axes: every day, week and month of the period (all time: since the first event)
	const from = range.from ?? first?.day ?? today;
	const last = range.to < today ? range.to : today;
	const dayList: string[] = [];
	for (let d = from; d <= range.to; d = addDays(d, 1)) dayList.push(d);
	const weekList: string[] = [];
	// At most a year of weeks: the bars would be too thin
	for (let w = weekOf(last); w >= weekOf(from) && weekList.length < 53; w = addDays(w, -7))
		weekList.unshift(w);
	const monthList: string[] = [];
	for (let m = from.slice(0, 7); m <= last.slice(0, 7); m = shiftMonth(m, 1)) monthList.push(m);

	const dow = Array<number>(7).fill(0);
	const hours = Array<number>(24).fill(0);
	for (const r of habits) {
		dow[r.dow - 1] += r.count;
		hours[r.hour] += r.count;
	}

	const calendar = new Map<
		string,
		{
			posters: { mediaId: number; title: string; posterUrl: string | null }[];
			events: typeof monthEvents;
		}
	>();
	for (const e of monthEvents) {
		let day = calendar.get(e.day);
		if (!day) calendar.set(e.day, (day = { posters: [], events: [] }));
		day.events.push(e);
		if (!day.posters.some((p) => p.mediaId === e.mediaId))
			day.posters.push({ mediaId: e.mediaId, title: e.title, posterUrl: e.posterUrl });
	}

	return {
		filters: { ...filters, month },
		firstYear: Number((first?.day ?? today).slice(0, 4)),
		totals: { minutes, completed, units },
		heatmap: dayList.map((d) => ({
			day: d,
			...(days.get(d) ?? { minutes: 0, units: 0, count: 0 })
		})),
		weeks: weekList.map((w) => ({
			week: w,
			...(weeks.get(w) ?? { minutes: zeros(), units: zeros() })
		})),
		months: monthList.map((m) => ({
			month: m,
			...(months.get(m) ?? { completed: zeros(), minutes: zeros() })
		})),
		dow,
		hours,
		scores: scores.map((s) => ({ score: s.score!, count: s.count })),
		genres: topGenres,
		// The current streak only means something when the period runs to today
		streaks: (({ longest, current }) => ({
			longest,
			current: range.to >= today ? current : null
		}))(streaks([...days.keys()], today)),
		calendar: Object.fromEntries(calendar)
	};
}

export type UserStats = Awaited<ReturnType<typeof userStats>>;

/**
 * The current streak alone (#127, celebrations at 7, 30 and 100 days): days with activity that
 * the stats page counts (no imports, exact dates), up to the last 101 days.
 */
export async function currentStreak(db: Db, userId: string, now = new Date()) {
	const today = dayKey(now);
	const rows = await db
		.selectDistinct({ day: sql<string>`to_char(${local}, 'YYYY-MM-DD')` })
		.from(activityEvents)
		.where(
			and(
				eq(activityEvents.userId, userId),
				gte(activityEvents.occurredAt, new Date(now.getTime() - 101 * 86_400_000)),
				ne(activityEvents.source, 'import'),
				sql`(${activityEvents.precision} is null or ${activityEvents.precision} = 'day')`
			)
		);
	return streaks(
		rows.map((r) => r.day),
		today
	).current;
}
