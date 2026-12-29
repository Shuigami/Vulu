import { db } from '#lib/server/app.ts';
import { dateFormat } from '#lib/server/calendar.ts';
import { requireUser } from '#lib/server/guard.ts';
import { markSocialSeen, socialNotifications } from '#lib/server/social-notifications.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const readAt = Date.now();
	const groups = await socialNotifications(db, requireUser(locals, url).id);
	const when = dateFormat(locals.locale, {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	});
	return { readAt, groups: groups.map(({ at, ...g }) => ({ ...g, when: when.format(at) })) };
};

export const actions: Actions = {
	/** Posted by the page once shown, not by the load: links are preloaded on hover. */
	seen: async ({ request, locals, url }) => {
		const readAt = Number((await request.formData()).get('readAt'));
		// Up to what was on screen: something that came meanwhile stays new
		const at = Number.isInteger(readAt) ? Math.min(readAt, Date.now()) : Date.now();
		await markSocialSeen(db, requireUser(locals, url).id, new Date(at));
	}
};
