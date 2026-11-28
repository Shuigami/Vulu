import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser, viewerId as viewerOf } from '#lib/server/guard.ts';
import { listsOf } from '#lib/server/lists.ts';
import { RECAP_YEAR } from '#lib/server/recap.ts';
import { feed, feedView, follow, profileByUsername, unfollow } from '#lib/server/social.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const viewerId = viewerOf(locals);
	const profile = await profileByUsername(db, params.username, viewerId);
	if (!profile) error(404, messages(locals.locale).errors.profileNotFound);
	const [{ items }, lists] = await Promise.all([
		feed(db, { viewerId, userId: profile.user.id, limit: 20 }),
		listsOf(db, profile.user.id, viewerId)
	]);
	return { profile, activity: feedView(items, locals.locale), lists, recapYear: RECAP_YEAR };
};

export const actions: Actions = {
	follow: async ({ params, locals, url }) => {
		await follow(db, requireUser(locals, url).id, params.username);
	},
	unfollow: async ({ params, locals, url }) => {
		await unfollow(db, requireUser(locals, url).id, params.username);
	}
};
