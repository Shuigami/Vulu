// Release notifications: each morning, the followed movies and episodes out today,
// by e-mail (opt-in) and web push (every subscribed device). Sent by the worker.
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
		.select({ releaseEmail: notificationSettings.releaseEmail })
		.from(notificationSettings)
		.where(eq(notificationSettings.userId, userId));
	return { releaseEmail: settings?.releaseEmail ?? false };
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
};
type Recipient = {
	userId: string;
	email: string;
	name: string;
	locale: Locale;
	releaseEmail: boolean;
};

/** Today's releases of followed works, for users with e-mail on or a push device. */
export async function releasesOfDay(db: Db, from: Date, to: Date) {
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

	const byUser = new Map<string, { recipient: Recipient; releases: Release[] }>();
	for (const r of rows) {
		let user = byUser.get(r.userId);
		if (!user) {
			const recipient = {
				userId: r.userId,
				email: r.email,
				name: r.displayName ?? r.username,
				locale: isLocale(r.locale) ? r.locale : DEFAULT_LOCALE,
				releaseEmail: r.releaseEmail ?? false
			};
			user = { recipient, releases: [] };
			byUser.set(r.userId, user);
		}
		let release = user.releases.find((m) => m.mediaId === r.mediaId);
		if (!release) {
			release = { mediaId: r.mediaId, title: r.title, episodes: [] };
			user.releases.push(release);
		}
		const { locale } = user.recipient;
		release.episodes.push({
			label: r.type === 'movie' ? '' : episodeLabel(r, locale),
			time: describeAirDate(r.airDate!, locale).time
		});
	}
	return [...byUser.values()];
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
export type PushMessage = { title: string; body: string; url: string; tag: string };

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
		tag: `releases-${day}`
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
	for (const { recipient, releases } of await releasesOfDay(db, from, to)) {
		if (!(await claimDay(db, recipient.userId, day))) continue;
		stats.users++;
		try {
			if (recipient.releaseEmail) {
				await options.sendMail(
					releaseMail(recipient.email, recipient.name, releases, options.origin, recipient.locale)
				);
				stats.mails++;
			}
			if (options.sendPush)
				stats.pushes += await pushToUser(
					db,
					recipient.userId,
					releasePush(releases, day, recipient.locale),
					options.sendPush
				);
		} catch (err) {
			// The day stays claimed: better one missed notification than the same one twice
			console.error(`[notifications] user ${recipient.userId}`, err);
		}
	}
	return stats;
}
