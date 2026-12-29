// Release notifications: each morning, the followed movies and episodes out today,
// by e-mail (opt-in) and web push (every subscribed device); timed episodes as they come out for
// members who prefer it (`release_timing`). Sent by the worker.
import { and, asc, eq, exists, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { DEFAULT_LOCALE, isLocale, messages, type Locale } from '../i18n';
import { describeAirDate, episodeLabel, FOLLOWED, releases, startOfToday } from './calendar';
import type { Db } from './db';
import {
	libraryEntries,
	media,
	notificationSettings,
	pushSubscriptions,
	seasons,
	users
} from './db/schema';
import type { Mail, SendMail } from './mail';
import type { PushSubscriptionKeys, SendPush } from './webpush';

export async function getNotificationSettings(db: Db, userId: string) {
	const [settings] = await db
		.select({
			releaseEmail: notificationSettings.releaseEmail,
			releaseTiming: notificationSettings.releaseTiming
		})
		.from(notificationSettings)
		.where(eq(notificationSettings.userId, userId));
	return {
		releaseEmail: settings?.releaseEmail ?? false,
		releaseTiming: settings?.releaseTiming ?? ('morning' as ReleaseTiming)
	};
}

/** Push notifications: everything in the morning, or timed episodes when they come out. */
export const RELEASE_TIMINGS = ['morning', 'release'] as const;
export type ReleaseTiming = (typeof RELEASE_TIMINGS)[number];

export async function setReleaseTiming(db: Db, userId: string, releaseTiming: ReleaseTiming) {
	// From now on: what came out before is not announced again
	const set = { releaseTiming, lastReleaseAt: new Date() };
	await db
		.insert(notificationSettings)
		.values({ userId, ...set })
		.onConflictDoUpdate({ target: notificationSettings.userId, set });
}

export async function setReleaseEmail(db: Db, userId: string, releaseEmail: boolean) {
	await db
		.insert(notificationSettings)
		.values({ userId, releaseEmail })
		.onConflictDoUpdate({ target: notificationSettings.userId, set: { releaseEmail } });
}

/** Saves a device; a browser signed in to another account now notifies this one. */
export async function savePushSubscription(db: Db, userId: string, sub: PushSubscriptionKeys) {
	await db
		.insert(pushSubscriptions)
		.values({ userId, ...sub })
		.onConflictDoUpdate({
			target: pushSubscriptions.endpoint,
			set: { userId, p256dh: sub.p256dh, auth: sub.auth }
		});
}

export async function removePushSubscription(db: Db, userId: string, endpoint: string) {
	await db
		.delete(pushSubscriptions)
		.where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

/** One work out today, its episodes in airing order (a movie: a single one without a label). */
export type Release = {
	mediaId: number;
	title: string;
	episodes: { label: string; time: string | null }[];
	/**
	 * What "Seen" on the notification posts: the counter it brings the entry to (null: a movie,
	 * completed) and how many episodes that is. Only when all of it is out and nothing is missing
	 * before it, so one tap never marks episodes the notification does not name.
	 */
	seen?: { entryId: number; to: number | null; count: number };
};
type Recipient = {
	userId: string;
	email: string;
	name: string;
	locale: Locale;
	releaseEmail: boolean;
	releaseTiming: ReleaseTiming;
	lastReleaseAt: Date | null;
};

type Row = {
	mediaId: number;
	type: string;
	title: string;
	airDate: Date | null;
	number: number;
	absoluteNumber: number | null;
	seasonNumber: number | null;
	entryId: number;
	progress: number;
};
/** One line per work, its episodes in airing order. */
function byWork(rows: Row[], locale: Locale, now: Date): Release[] {
	return [...Map.groupBy(rows, (r) => r.mediaId).values()].map((eps) => {
		const [{ mediaId, title, type, entryId, progress }] = eps;
		const to = Math.max(...eps.map((e) => e.absoluteNumber ?? 0));
		const movie = type === 'movie';
		const markable =
			eps.every((e) => e.airDate! <= now && (movie || e.absoluteNumber)) &&
			(movie || to === progress + eps.length);
		return {
			mediaId,
			title,
			episodes: eps.map((e) => ({
				label: movie ? '' : episodeLabel(e, locale),
				time: describeAirDate(e.airDate!, locale).time
			})),
			...(markable && { seen: { entryId, to: movie ? null : to, count: eps.length } })
		};
	});
}

/**
 * Releases of followed works between `from` and `to`, for users with e-mail on or a push device:
 * all of them, and those the push names (`push`: without timed episodes for members who get
 * these as they come out).
 */
export async function releasesOfDay(db: Db, from: Date, to: Date, now = new Date()) {
	const hasDevice = exists(
		db
			.select({ id: pushSubscriptions.id })
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.userId, users.id))
	);
	const out = releases(db);
	const rows = await db
		.select({
			userId: users.id,
			email: users.email,
			username: users.username,
			displayName: users.displayName,
			locale: users.locale,
			releaseEmail: notificationSettings.releaseEmail,
			releaseTiming: notificationSettings.releaseTiming,
			lastReleaseAt: notificationSettings.lastReleaseAt,
			entryId: libraryEntries.id,
			progress: libraryEntries.progress,
			absoluteNumber: out.absoluteNumber,
			mediaId: media.id,
			type: media.type,
			// In the recipient's language (#180)
			title: sql<string>`coalesce(${media.extra} -> 'i18n' -> ${users.locale} ->> 'title', ${media.title})`,
			airDate: out.airDate,
			number: out.number,
			seasonNumber: seasons.number
		})
		.from(out)
		.innerJoin(media, eq(media.id, out.mediaId))
		.innerJoin(
			libraryEntries,
			and(
				eq(libraryEntries.mediaId, media.id),
				inArray(libraryEntries.status, [...FOLLOWED]),
				eq(libraryEntries.notInterested, false)
			)
		)
		.innerJoin(users, eq(users.id, libraryEntries.userId))
		.leftJoin(notificationSettings, eq(notificationSettings.userId, users.id))
		.leftJoin(seasons, eq(seasons.id, out.seasonId))
		.where(
			and(
				gte(out.airDate, from),
				lt(out.airDate, to),
				or(eq(notificationSettings.releaseEmail, true), hasDevice)
			)
		)
		.orderBy(asc(users.id), asc(out.airDate), asc(media.title), asc(out.number));

	return [...Map.groupBy(rows, (r) => r.userId).values()].map((mine) => {
		const [r] = mine;
		const recipient: Recipient = {
			userId: r.userId,
			email: r.email,
			name: r.displayName ?? r.username,
			locale: isLocale(r.locale) ? r.locale : DEFAULT_LOCALE,
			releaseEmail: r.releaseEmail ?? false,
			releaseTiming: r.releaseTiming ?? 'morning',
			lastReleaseAt: r.lastReleaseAt
		};
		const timed = (e: Row) => describeAirDate(e.airDate!, DEFAULT_LOCALE).time !== null;
		const works = (keep: (e: Row) => boolean) => byWork(mine.filter(keep), recipient.locale, now);
		return {
			recipient,
			releases: works(() => true),
			push: works((e) => recipient.releaseTiming === 'morning' || !timed(e)),
			/** Timed episodes not announced yet, for `sendReleasesOut`. */
			out: works((e) => timed(e) && e.airDate! > (recipient.lastReleaseAt ?? from))
		};
	});
}

/** "One Piece, Ep. 1120, at 17:30", "The Bear, S3E1 to S3E10". */
export function releaseLine(r: Release, locale: Locale) {
	const m = messages(locale);
	const first = r.episodes[0];
	const last = r.episodes[r.episodes.length - 1];
	const episodes =
		r.episodes.length === 1 ? first.label : m.home.episodeRange(first.label, last.label);
	return `${r.title}${episodes && `, ${episodes}`}${first.time ? m.notify.at(first.time) : ''}`;
}

/** "One Piece", "One Piece and The Bear", "One Piece, The Bear and 2 others". */
function titles(releases: Release[], locale: Locale) {
	const m = messages(locale).notify;
	const names = releases.map((r) => r.title);
	if (names.length === 1) return names[0];
	if (names.length === 2) return m.two(names[0], names[1]);
	return m.more(`${names[0]}, ${names[1]}`, names.length - 2);
}

export function releaseMail(
	to: string,
	name: string,
	releases: Release[],
	origin: string,
	locale: Locale
): Mail {
	const m = messages(locale).notify;
	return {
		to,
		subject: m.subject(titles(releases, locale)),
		text: [
			m.hello(name),
			'',
			m.today,
			...releases.map((r) => `- ${releaseLine(r, locale)}`),
			'',
			m.calendar(`${origin}/calendar`),
			'',
			m.unsubscribe(`${origin}/settings`)
		].join('\n')
	};
}

/** Push payload, read by the service worker; `url` is relative to the app's root. */
export type PushMessage = {
	title: string;
	body: string;
	url: string;
	tag: string;
	/** A "Seen" button, where the system shows buttons (not on iOS); see /entry/seen. */
	seen?: { label: string } & NonNullable<Release['seen']>;
};

const PUSH_LINES = 4;

export function releasePush(releases: Release[], day: string, locale: Locale): PushMessage {
	const m = messages(locale).notify;
	const lines = releases.slice(0, PUSH_LINES).map((r) => releaseLine(r, locale));
	const more = releases.length - lines.length;
	if (more > 0) lines.push(m.andMore(more));
	return {
		title: m.title,
		body: lines.join('\n'),
		url: releases.length === 1 ? `media/${releases[0].mediaId}` : 'calendar',
		// One notification a day: a replay replaces it instead of stacking
		tag: `releases-${day}`,
		...seenButton(releases, locale)
	};
}

const seenButton = ([r, ...others]: Release[], locale: Locale) =>
	r.seen && !others.length ? { seen: { label: messages(locale).notify.seen, ...r.seen } } : {};

/** An episode just out, for members who asked to know at that moment. */
export function outPush(r: Release, now: Date, locale: Locale): PushMessage {
	const m = messages(locale);
	const first = r.episodes[0].label;
	const last = r.episodes[r.episodes.length - 1].label;
	return {
		title: r.title,
		body: m.notify.justOut(first === last ? first : m.home.episodeRange(first, last)),
		url: `media/${r.mediaId}`,
		tag: `release-${r.mediaId}-${now.getTime()}`,
		...seenButton([r], locale)
	};
}

/** Marks `day` as notified for the user; false when it already was (job replayed). */
async function claimDay(db: Db, userId: string, day: string) {
	const claimed = await db
		.insert(notificationSettings)
		.values({ userId, lastReleaseDay: day })
		.onConflictDoUpdate({
			target: notificationSettings.userId,
			set: { lastReleaseDay: day },
			setWhere: or(
				isNull(notificationSettings.lastReleaseDay),
				lt(notificationSettings.lastReleaseDay, day)
			)
		})
		.returning({ userId: notificationSettings.userId });
	return claimed.length > 0;
}

/** Sends to every device of the user, dropping the ones the push service says are gone. */
export async function pushToUser(db: Db, userId: string, message: PushMessage, sendPush: SendPush) {
	const subs = await db
		.select()
		.from(pushSubscriptions)
		.where(eq(pushSubscriptions.userId, userId));
	let sent = 0;
	for (const sub of subs) {
		const result = await sendPush(sub, message);
		if (result === 'sent') sent++;
		if (result === 'gone')
			await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
	}
	return sent;
}

export type NotifyOptions = {
	sendMail: SendMail;
	/** Null when VAPID keys are not configured: e-mail only. */
	sendPush: SendPush | null;
	/** Public URL of the app, for the links in e-mails. */
	origin: string;
	now?: Date;
};

/** The daily job: today's (Paris) releases to each user, once a day. */
export async function sendReleaseNotifications(db: Db, options: NotifyOptions) {
	const from = startOfToday(options.now);
	const to = startOfToday(new Date(from.getTime() + 36 * 3600_000)); // next local midnight
	const day = describeAirDate(from, DEFAULT_LOCALE).dayKey;
	const stats = { users: 0, mails: 0, pushes: 0 };
	for (const { recipient, releases, push } of await releasesOfDay(db, from, to, options.now)) {
		if (!(await claimDay(db, recipient.userId, day))) continue;
		stats.users++;
		try {
			if (recipient.releaseEmail) {
				await options.sendMail(
					releaseMail(recipient.email, recipient.name, releases, options.origin, recipient.locale)
				);
				stats.mails++;
			}
			if (options.sendPush && push.length)
				stats.pushes += await pushToUser(
					db,
					recipient.userId,
					releasePush(push, day, recipient.locale),
					options.sendPush
				);
		} catch (err) {
			// The day stays claimed: better one missed notification than the same one twice
			console.error(`[notifications] user ${recipient.userId}`, err);
		}
	}
	return stats;
}

/** Later than this, an episode is no news any more (the worker was down). */
const OUT_WINDOW = 2 * 3600_000;

/**
 * Every few minutes: the timed episodes that came out since the last run, pushed to the members
 * who chose "when it comes out". The mark moves first, so a replay sends nothing twice.
 */
export async function sendReleasesOut(
	db: Db,
	{ sendPush, now = new Date() }: Pick<NotifyOptions, 'sendPush' | 'now'>
) {
	let pushes = 0;
	if (!sendPush) return pushes;
	const from = new Date(now.getTime() - OUT_WINDOW);
	const until = new Date(now.getTime() + 1);
	for (const { recipient, out } of await releasesOfDay(db, from, until, now)) {
		const { userId, lastReleaseAt, locale } = recipient;
		if (recipient.releaseTiming !== 'release' || !out.length) continue;
		const claimed = await db
			.update(notificationSettings)
			.set({ lastReleaseAt: now })
			.where(
				and(
					eq(notificationSettings.userId, userId),
					lastReleaseAt
						? eq(notificationSettings.lastReleaseAt, lastReleaseAt)
						: isNull(notificationSettings.lastReleaseAt)
				)
			)
			.returning({ userId: notificationSettings.userId });
		if (!claimed.length) continue;
		try {
			for (const r of out)
				pushes += await pushToUser(db, userId, outPush(r, now, locale), sendPush);
		} catch (err) {
			console.error(`[notifications] user ${userId}`, err);
		}
	}
	return pushes;
}
