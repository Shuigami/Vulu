// Upcoming releases a user follows: episodes of shows and anime, and movies.
import { titleSql } from './titles';
import { and, asc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Db } from './db';
import { episodes, libraryEntries, media, seasons, users } from './db/schema';
import { intlLocale, messages, type Locale } from '../i18n';

// shortcut: one timezone for everyone (French audience in V1); add users.timezone when needed.
export const TIMEZONE = 'Europe/Paris';

/** Statuses that count as "followed" for the calendar. */
export const FOLLOWED = ['planned', 'in_progress', 'paused'] as const;

/**
 * What comes out and when: every dated episode, and every movie as a single release on its date
 * here (#178), stored like TMDB's air dates (00:00 UTC, shown without a time).
 */
export const releases = (db: Db) =>
	unionAll(
		db
			.select({
				mediaId: episodes.mediaId,
				seasonId: episodes.seasonId,
				airDate: episodes.airDate,
				number: episodes.number,
				absoluteNumber: episodes.absoluteNumber,
				title: episodes.title
			})
			.from(episodes)
			.where(isNotNull(episodes.airDate)),
		db
			.select({
				mediaId: media.id,
				seasonId: sql<number | null>`null::bigint`,
				airDate: sql<Date | null>`${media.startDate}::timestamp at time zone 'UTC'`,
				number: sql<number>`1`,
				absoluteNumber: sql<number | null>`null::int`,
				title: sql<string | null>`null`
			})
			.from(media)
			.where(and(eq(media.type, 'movie'), isNotNull(media.startDate)))
	).as('releases');

export function upcomingEpisodes(db: Db, userId: string, from: Date, to: Date) {
	const out = releases(db);
	return db
		.select({
			airDate: out.airDate,
			number: out.number,
			absoluteNumber: out.absoluteNumber,
			title: out.title,
			seasonNumber: seasons.number,
			mediaId: media.id,
			mediaTitle: titleSql(),
			type: media.type,
			posterUrl: media.posterUrl,
			totalUnits: media.totalUnits,
			progress: libraryEntries.progress,
			runtimeMinutes: media.runtimeMinutes,
			entryId: libraryEntries.id,
			status: libraryEntries.status
		})
		.from(out)
		.innerJoin(media, eq(media.id, out.mediaId))
		.innerJoin(
			libraryEntries,
			and(
				eq(libraryEntries.mediaId, media.id),
				eq(libraryEntries.userId, userId),
				inArray(libraryEntries.status, [...FOLLOWED]),
				eq(libraryEntries.notInterested, false)
			)
		)
		.leftJoin(seasons, eq(seasons.id, out.seasonId))
		.where(and(gte(out.airDate, from), lt(out.airDate, to)))
		.orderBy(asc(out.airDate), asc(media.title), asc(out.number));
}

/** How many members follow a work, counting only what anyone may see (public entries). */
const publicFollowers = sql<number>`(select count(*)::int from ${libraryEntries}
	join ${users} on ${users.id} = ${libraryEntries.userId}
	where ${libraryEntries.mediaId} = ${media.id}
		and ${libraryEntries.status} in ('planned', 'in_progress', 'paused')
		and not ${libraryEntries.notInterested} and not ${libraryEntries.isPrivate}
		and ${users.profileVisibility} <> 'private')`;

/**
 * The signed-out calendar (#182): releases between `from` and `to` of the `limit` works
 * most followed on Vulu, by air date.
 */
export async function popularUpcoming(db: Db, from: Date, to: Date, limit = 20) {
	const out = releases(db);
	const rows = await db
		.select({
			airDate: out.airDate,
			number: out.number,
			absoluteNumber: out.absoluteNumber,
			title: out.title,
			seasonNumber: seasons.number,
			mediaId: media.id,
			mediaTitle: titleSql(),
			type: media.type,
			posterUrl: media.posterUrl,
			totalUnits: media.totalUnits,
			followers: publicFollowers
		})
		.from(out)
		.innerJoin(media, eq(media.id, out.mediaId))
		.leftJoin(seasons, eq(seasons.id, out.seasonId))
		.where(and(gte(out.airDate, from), lt(out.airDate, to), sql`${publicFollowers} > 0`))
		.orderBy(asc(out.airDate), asc(media.title), asc(out.number));
	const top = new Set(
		[...new Map(rows.map((r) => [r.mediaId, r.followers]))]
			.sort((a, b) => b[1] - a[1])
			.slice(0, limit)
			.map(([id]) => id)
	);
	return rows.filter((r) => top.has(r.mediaId));
}

/** Next episode of a media airing from `from` on, or undefined. */
export async function nextEpisode(db: Db, mediaId: number, from: Date) {
	const [next] = await db
		.select({ airDate: episodes.airDate, number: episodes.number, seasonNumber: seasons.number })
		.from(episodes)
		.leftJoin(seasons, eq(seasons.id, episodes.seasonId))
		.where(and(eq(episodes.mediaId, mediaId), gte(episodes.airDate, from)))
		.orderBy(asc(episodes.airDate))
		.limit(1);
	return next;
}

/** Midnight today in TIMEZONE, as an instant. */
export function startOfToday(now = new Date()): Date {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: TIMEZONE,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(now);
	const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
	// Time elapsed since local midnight, subtracted from now
	const sinceMidnight = (get('hour') * 3600 + get('minute') * 60 + get('second')) * 1000;
	return new Date(now.getTime() - (now.getTime() % 1000) - sinceMidnight);
}

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE });

const formatters = new Map<string, Intl.DateTimeFormat>();
/** A formatter in the locale's language and TIMEZONE (unless `options` says otherwise), cached. */
export function dateFormat(locale: Locale, options: Intl.DateTimeFormatOptions) {
	const key = locale + JSON.stringify(options);
	let f = formatters.get(key);
	if (!f) {
		f = new Intl.DateTimeFormat(intlLocale[locale], { timeZone: TIMEZONE, ...options });
		formatters.set(key, f);
	}
	return f;
}
const dayLabel = (d: Date, locale: Locale) =>
	dateFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(d);

/** "12 Mar 2024" / "12 mars 2024", in TIMEZONE. */
export const shortDate = (d: Date, locale: Locale) =>
	dateFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(d);

/** TMDB only gives a date (stored at 00:00 UTC); AniList gives the exact airing time. */
const hasTime = (d: Date) => d.getUTCHours() !== 0 || d.getUTCMinutes() !== 0;

/** Formats dates on the server, so the page does not depend on the browser's timezone. */
export function describeAirDate(d: Date, locale: Locale) {
	return {
		dayKey: dayKeyFormat.format(d),
		day: dayLabel(d, locale),
		weekday: dateFormat(locale, { weekday: 'short' }).format(d),
		dayNumber: dateFormat(locale, { day: 'numeric' }).format(d),
		time: hasTime(d)
			? dateFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
			: null
	};
}

/** "S2E3" for seasons, "Ep. 12" for anime, "Special 1" for season 0, "Release" for a movie. */
export function episodeLabel(
	e: { seasonNumber: number | null; number: number; type?: string },
	locale: Locale
) {
	const m = messages(locale).episode;
	if (e.type === 'movie') return m.movie;
	if (e.seasonNumber === null) return m.absolute(e.number);
	if (e.seasonNumber === 0) return m.special(e.number);
	return m.season(e.seasonNumber, e.number);
}

/** "2026-11-30": the day of an instant in TIMEZONE. */
export const dayKey = (d: Date) => dayKeyFormat.format(d);

/** "2026-11" for the current month in TIMEZONE. */
export const currentMonth = (now = new Date()) => dayKeyFormat.format(now).slice(0, 7);

/** "2026-11" moved by `delta` months. */
export function shiftMonth(month: string, delta: number) {
	const [y, m] = month.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** Local midnights (TIMEZONE) bounding the month, as instants. */
export function monthRange(month: string) {
	const [y, m] = month.split('-').map(Number);
	// Noon UTC is the same calendar day in Paris, so startOfToday gives its local midnight.
	return {
		from: startOfToday(new Date(Date.UTC(y, m - 1, 1, 12))),
		to: startOfToday(new Date(Date.UTC(y, m, 1, 12)))
	};
}

/** Weeks of the month, Monday first, padded with the neighbouring months' days. */
export function monthGrid(month: string, locale: Locale) {
	const [y, m] = month.split('-').map(Number);
	const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
	const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
	return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => {
		const d = new Date(Date.UTC(y, m - 1, 1 + i - lead, 12));
		return {
			key: d.toISOString().slice(0, 10),
			day: d.getUTCDate(),
			inMonth: i >= lead && i < lead + days,
			label: dayLabel(d, locale)
		};
	});
}

export const monthLabel = (month: string, locale: Locale) =>
	dateFormat(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(
		new Date(`${month}-15T12:00:00Z`)
	);

/** "just now", "3 h ago", "yesterday", "4 d ago", then "12 Nov" (activity feeds). */
export function timeAgo(d: Date, locale: Locale, now = new Date()) {
	const m = messages(locale).time;
	const minutes = Math.floor((now.getTime() - d.getTime()) / 60_000);
	if (minutes < 1) return m.now;
	if (minutes < 60) return m.minutes(minutes);
	if (minutes < 24 * 60) return m.hours(Math.floor(minutes / 60));
	const days = Math.round((startOfToday(now).getTime() - startOfToday(d).getTime()) / 86_400_000);
	if (days <= 1) return m.yesterday;
	if (days < 7) return m.days(days);
	// Backdated completions and imports reach far back: the year shows when it is not this one
	const year = (x: Date) => dateFormat(locale, { year: 'numeric' }).format(x);
	return dateFormat(locale, {
		day: 'numeric',
		month: 'short',
		...(year(d) !== year(now) && { year: 'numeric' })
	}).format(d);
}

/** When a journal event happened, as precisely as it is known (completions dated after the fact, #102). */
export function eventWhen(
	d: Date,
	precision: 'day' | 'month' | 'year' | 'unknown' | null,
	locale: Locale,
	now = new Date()
) {
	if (precision === 'unknown') return messages(locale).completion.unknownDate;
	if (precision === 'year') return dateFormat(locale, { year: 'numeric' }).format(d);
	if (precision === 'month')
		return dateFormat(locale, { month: 'long', year: 'numeric' }).format(d);
	if (precision === 'day') return dateFormat(locale, { dateStyle: 'medium' }).format(d);
	return timeAgo(d, locale, now);
}
