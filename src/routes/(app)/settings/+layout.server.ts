import { VAPID_PUBLIC_KEY } from '$app/env/private';
import { count, eq } from 'drizzle-orm';
import { db } from '#lib/server/app.ts';
import { challengeOf, challengeYears } from '#lib/server/challenges.ts';
import { pushSubscriptions, users } from '#lib/server/db/schema.ts';
import { requireUser } from '#lib/server/guard.ts';
import { getNotificationSettings } from '#lib/server/notifications.ts';
import type { LayoutServerLoad } from './$types';

// What every settings section shows or summarises (#186): the home rows read it too
export const load: LayoutServerLoad = async ({ locals, cookies, url }) => {
	const userId = requireUser(locals, url).id;
	const year = challengeYears()[0];
	const [[u], [{ devices }], notifications, goals] = await Promise.all([
		db
			.select({
				username: users.username,
				profileVisibility: users.profileVisibility,
				ratingScale: users.ratingScale,
				spoilers: users.spoilers,
				bookUnit: users.bookUnit,
				displayName: users.displayName,
				avatarUrl: users.avatarUrl,
				email: users.email
			})
			.from(users)
			.where(eq(users.id, userId)),
		db
			.select({ devices: count() })
			.from(pushSubscriptions)
			.where(eq(pushSubscriptions.userId, userId)),
		getNotificationSettings(db, userId),
		challengeOf(db, userId, year, userId)
	]);
	// Set by the theme choice; hooks.server.ts applies it to every page
	const cookie = cookies.get('theme');
	const theme: 'light' | 'dark' | 'system' =
		(['light', 'dark'] as const).find((t) => t === cookie) ?? 'system';
	return {
		...u,
		theme,
		wide: cookies.get('layout') === 'wide',
		// Without VAPID keys the notifications offer e-mail only
		notifications: { ...notifications, devices, vapidPublicKey: VAPID_PUBLIC_KEY ?? null },
		goals: { year, count: goals.length }
	};
};
