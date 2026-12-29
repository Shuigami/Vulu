import { isSpoilerMode, type SpoilerMode } from '#lib/labels.ts';
import { db } from '#lib/server/app.ts';
import { challengeOf } from '#lib/server/challenges.ts';
import { countSocial } from '#lib/server/social-notifications.ts';
import { currentStreak, dayKey } from '#lib/server/stats.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Milestones the app celebrates when they change (#127): the current streak and the yearly goals
 * reached. Read again with the page data after each change (invalidateAll).
 */
async function milestones(userId: string) {
	const now = new Date();
	const [streak, goals] = await Promise.all([
		currentStreak(db, userId, now),
		challengeOf(db, userId, Number(dayKey(now).slice(0, 4)), userId)
	]);
	return { streak, goals: goals.filter((g) => g.done >= g.goal).map((g) => g.type) };
}

// Browsing is open to signed-out visitors; personal pages and actions call requireUser.
export const load: LayoutServerLoad = async ({ locals }) => ({
	milestones: locals.user ? await milestones(locals.user.id) : null,
	/** The bell: what others did since it was last opened. */
	socialCount: locals.user ? await countSocial(db, locals.user.id) : 0,
	user: locals.user && {
		// Always set: the sign-up hook picks one (src/lib/server/auth)
		username: locals.user.username!,
		displayName: locals.user.name,
		avatarUrl: locals.user.image ?? null
	},
	ratingScale: locals.user?.ratingScale ?? 5,
	// Signed-out visitors see everything (#125)
	spoilers: (locals.user && isSpoilerMode(locals.user.spoilers)
		? locals.user.spoilers
		: 'off') as SpoilerMode
});
