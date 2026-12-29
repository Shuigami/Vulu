// The calendar as an iCalendar feed (RFC 5545) for Google, Apple or any calendar app: a secret
// address per member (`users.calendar_token`), replaced or removed from the settings.
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { DEFAULT_LOCALE, isLocale, messages, type Locale } from '../i18n';
import { dayKey, describeAirDate, episodeLabel, upcomingEpisodes } from './calendar';
import type { Db } from './db';
import { users } from './db/schema';
import { requestLocale } from './titles';

const DAY = 86_400_000;
/** What the feed covers: a month back, six ahead. */
const PAST = 30 * DAY;
const AHEAD = 180 * DAY;
/** An episode without a known runtime. */
const MINUTES = 30;

export async function calendarToken(db: Db, userId: string) {
	const [row] = await db
		.select({ token: users.calendarToken })
		.from(users)
		.where(eq(users.id, userId));
	return row?.token ?? null;
}

/** A new address (the previous one stops working), or none. */
export async function setCalendarToken(db: Db, userId: string, on: boolean) {
	const calendarToken = on ? randomBytes(24).toString('base64url') : null;
	await db.update(users).set({ calendarToken }).where(eq(users.id, userId));
	return calendarToken;
}

const escape = (text: string) =>
	text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r\n|\r|\n/g, '\\n');

/** Lines of at most 75 bytes, continued by a space; characters are never cut in two. */
export function fold(line: string) {
	const out: string[] = [];
	let current = '';
	let size = 0;
	for (const char of line) {
		const bytes = Buffer.byteLength(char);
		if (size + bytes > 75) {
			out.push(current);
			current = ' ';
			size = 1;
		}
		current += char;
		size += bytes;
	}
	return [...out, current].join('\r\n');
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const nextDay = (key: string) =>
	new Date(Date.parse(`${key}T12:00:00Z`) + DAY).toISOString().slice(0, 10);

type FeedRow = Awaited<ReturnType<typeof upcomingEpisodes>>[number];

export function icalendar(
	rows: FeedRow[],
	{
		origin,
		locale,
		hideTitles,
		now
	}: { origin: string; locale: Locale; hideTitles: boolean; now: Date }
) {
	const events = rows.flatMap((r) => {
		const at = r.airDate!;
		const day = dayKey(at);
		// All day when only the date is known
		const when = describeAirDate(at, locale).time
			? [
					`DTSTART:${stamp(at)}`,
					`DTEND:${stamp(new Date(at.getTime() + (r.runtimeMinutes ?? MINUTES) * 60_000))}`
				]
			: [
					`DTSTART;VALUE=DATE:${day.replaceAll('-', '')}`,
					`DTEND;VALUE=DATE:${nextDay(day).replaceAll('-', '')}`
				];
		// Titles of episodes not seen stay hidden when the member hides them (#125)
		const seen = (r.absoluteNumber ?? Infinity) <= r.progress;
		const title = r.title && (!hideTitles || seen) ? r.title : null;
		const url = `${origin}/media/${r.mediaId}`;
		return [
			'BEGIN:VEVENT',
			// The same episode keeps its event when its date moves
			`UID:${r.mediaId}-${r.type === 'movie' ? 'movie' : `${r.seasonNumber ?? 'x'}-${r.number}`}@vulu`,
			`DTSTAMP:${stamp(now)}`,
			...when,
			`SUMMARY:${escape(`${r.mediaTitle} · ${episodeLabel(r, locale)}`)}`,
			`DESCRIPTION:${escape([title, url].filter(Boolean).join('\n'))}`,
			`URL:${url}`,
			'TRANSP:TRANSPARENT',
			'END:VEVENT'
		];
	});
	return (
		[
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'PRODID:-//Vulu//Calendar//EN',
			'CALSCALE:GREGORIAN',
			'METHOD:PUBLISH',
			`X-WR-CALNAME:${escape(messages(locale).ical.name)}`,
			'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
			'X-PUBLISHED-TTL:PT6H',
			...events,
			'END:VCALENDAR'
		]
			.map(fold)
			.join('\r\n') + '\r\n'
	);
}

/** The feed behind a secret address; null when nobody has it. */
export async function calendarFeed(db: Db, token: string, origin: string, now = new Date()) {
	if (!/^[\w-]{32}$/.test(token)) return null;
	const [user] = await db
		.select({ id: users.id, locale: users.locale, spoilers: users.spoilers })
		.from(users)
		.where(eq(users.calendarToken, token));
	if (!user) return null;
	const locale = isLocale(user.locale) ? user.locale : DEFAULT_LOCALE;
	// Calendar apps send no cookie: the titles are in the member's language
	const rows = await requestLocale.run(locale, async () =>
		upcomingEpisodes(db, user.id, new Date(now.getTime() - PAST), new Date(now.getTime() + AHEAD))
	);
	return icalendar(rows, { origin, locale, hideTitles: user.spoilers === 'titles', now });
}
