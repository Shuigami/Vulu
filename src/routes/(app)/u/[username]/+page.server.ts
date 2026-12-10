import { error, fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { challengeOf, challengeYears } from '#lib/server/challenges.ts';
import { requireUser, viewerId as viewerOf } from '#lib/server/guard.ts';
import { listsOf } from '#lib/server/lists.ts';
import { RECAP_YEAR } from '#lib/server/recap.ts';
import {
	feed,
	feedView,
	follow,
	moveFavorite,
	profileByUsername,
	unfollow
} from '#lib/server/social.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const viewerId = viewerOf(locals);
	const profile = await profileByUsername(db, params.username, viewerId);
	if (!profile) error(404, messages(locals.locale).errors.profileNotFound);
	const [{ items }, lists, ...goals] = await Promise.all([
		feed(db, { viewerId, userId: profile.user.id, limit: 20 }),
		listsOf(db, profile.user.id, viewerId),
		...challengeYears().map((year) => challengeOf(db, profile.user.id, year, viewerId))
	]);
	// Yearly challenges with goals (this year, and next year's in December)
	const challenges = challengeYears()
		.map((year, i) => ({ year, goals: goals[i] }))
		.filter((c) => c.goals.length);
	// A shared challenge link (?defi=2027) previews the challenge card
	const shared = challenges.find((c) => String(c.year) === url.searchParams.get('defi')) ?? null;
	return {
		profile,
		activity: feedView(items, locals.locale),
		lists,
		recapYear: RECAP_YEAR,
		challenges,
		shared
	};
};

export const actions: Actions = {
	follow: async ({ params, locals, url }) => {
		await follow(db, requireUser(locals, url).id, params.username);
	},
	unfollow: async ({ params, locals, url }) => {
		await unfollow(db, requireUser(locals, url).id, params.username);
	},
	// The owner's own favorites, one place earlier or later
	moveFavorite: async ({ request, locals, url }) => {
		const form = await request.formData();
		const mediaId = Number(form.get('mediaId'));
		if (!Number.isInteger(mediaId)) return fail(400);
		await moveFavorite(db, requireUser(locals, url).id, mediaId, form.get('earlier') === 'true');
	}
};
