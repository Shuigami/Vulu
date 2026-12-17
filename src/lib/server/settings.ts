// Settings sections (#186): the choices saved one at a time, devices, muted works, the account.
import { and, desc, eq, gt } from 'drizzle-orm';
import type { Db } from './db';
import { accounts, libraryEntries, media, pushSubscriptions, sessions, users } from './db/schema';
import { isBookUnit, isSpoilerMode, RATING_SCALES } from '../labels';
import { titleSql } from './titles';

/** Error keys of `messages(locale).settings`. */
export type PreferenceError = 'badVisibility' | 'badScale' | 'badSpoilers' | 'badBookUnit';

/**
 * Saves the preferences present in `form` (each section posts only its own), checking each.
 * Returns the error key of the first invalid one, null once saved.
 */
export async function setPreferences(
	db: Db,
	userId: string,
	form: FormData
): Promise<PreferenceError | null> {
	const set: Partial<typeof users.$inferInsert> = {};
	const visibility = form.get('profileVisibility');
	if (visibility !== null) {
		if (visibility !== 'public' && visibility !== 'private') return 'badVisibility';
		set.profileVisibility = visibility;
	}
	const scale = form.get('ratingScale');
	if (scale !== null) {
		if (!RATING_SCALES.includes(Number(scale) as (typeof RATING_SCALES)[number])) return 'badScale';
		set.ratingScale = Number(scale);
	}
	const spoilers = form.get('spoilers');
	if (spoilers !== null) {
		if (!isSpoilerMode(spoilers)) return 'badSpoilers';
		set.spoilers = spoilers;
	}
	const bookUnit = form.get('bookUnit');
	if (bookUnit !== null) {
		if (!isBookUnit(bookUnit)) return 'badBookUnit';
		set.bookUnit = bookUnit;
	}
	if (Object.keys(set).length) await db.update(users).set(set).where(eq(users.id, userId));
	return null;
}

/** The devices receiving push notifications, newest first; the service names the browser. */
export async function pushDevices(db: Db, userId: string) {
	const rows = await db
		.select({
			id: pushSubscriptions.id,
			endpoint: pushSubscriptions.endpoint,
			createdAt: pushSubscriptions.createdAt
		})
		.from(pushSubscriptions)
		.where(eq(pushSubscriptions.userId, userId))
		.orderBy(desc(pushSubscriptions.createdAt));
	return rows.map((r) => ({ ...r, service: pushService(r.endpoint) }));
}

/** The browser family behind a push endpoint, from the push service's host. */
export function pushService(endpoint: string): 'apple' | 'google' | 'mozilla' | 'microsoft' | null {
	const host = URL.parse(endpoint)?.hostname ?? '';
	if (host.endsWith('push.apple.com')) return 'apple';
	if (host.endsWith('googleapis.com')) return 'google';
	if (host.endsWith('mozilla.com')) return 'mozilla';
	if (host.endsWith('notify.windows.com')) return 'microsoft';
	return null;
}

export async function removePushDevice(db: Db, userId: string, id: number) {
	await db
		.delete(pushSubscriptions)
		.where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.id, id)));
}

/** Works muted with "Not interested any more" (#140), to unmute from the settings. */
export function mutedWorks(db: Db, userId: string) {
	return db
		.select({
			entryId: libraryEntries.id,
			mediaId: media.id,
			type: media.type,
			title: titleSql(),
			posterUrl: media.posterUrl
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.notInterested, true)))
		.orderBy(desc(libraryEntries.updatedAt));
}

/** Deletes the account: everything of the user goes with it (foreign keys cascade). */
export async function deleteAccount(db: Db, userId: string) {
	await db.delete(users).where(eq(users.id, userId));
}

/** How the member signs in: a password or not, and the providers linked. */
export async function signInMethods(db: Db, userId: string) {
	const rows = await db
		.select({ id: accounts.id, providerId: accounts.providerId })
		.from(accounts)
		.where(eq(accounts.userId, userId));
	return {
		hasPassword: rows.some((r) => r.providerId === 'credential'),
		linked: rows.filter((r) => r.providerId !== 'credential')
	};
}

/** The member's open sessions, most recently active first, each named from its user agent. */
export async function openSessions(db: Db, userId: string, now = new Date()) {
	const rows = await db
		.select({ id: sessions.id, userAgent: sessions.userAgent, updatedAt: sessions.updatedAt })
		.from(sessions)
		.where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
		.orderBy(desc(sessions.updatedAt));
	return rows.map(({ userAgent, ...r }) => ({ ...r, device: deviceOf(userAgent) }));
}

/** "Firefox · Windows" from a user agent; null when it says neither. */
export function deviceOf(ua: string | null) {
	if (!ua) return null;
	const browser =
		[
			['Edg/', 'Edge'],
			['OPR/', 'Opera'],
			['Firefox/', 'Firefox'],
			['FxiOS/', 'Firefox'],
			['CriOS/', 'Chrome'],
			['Chrome/', 'Chrome'],
			['Safari/', 'Safari']
		].find(([k]) => ua.includes(k))?.[1] ?? null;
	const os =
		[
			['iPhone', 'iPhone'],
			['iPad', 'iPad'],
			['Android', 'Android'],
			['Windows', 'Windows'],
			['Mac OS X', 'macOS'],
			['CrOS', 'ChromeOS'],
			['Linux', 'Linux']
		].find(([k]) => ua.includes(k))?.[1] ?? null;
	return [browser, os].filter(Boolean).join(' · ') || null;
}
