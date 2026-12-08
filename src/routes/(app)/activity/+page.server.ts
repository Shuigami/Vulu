import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { feed, feedView, suggestedMembers } from '#lib/server/social.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const raw = url.searchParams.get('before');
	const before = raw ? new Date(raw) : undefined;
	const viewerId = requireUser(locals, url).id;
	const { items, next } = await feed(db, {
		viewerId,
		before: before && !Number.isNaN(before.getTime()) ? before : undefined
	});
	return {
		items: feedView(items, locals.locale),
		next: next?.toISOString() ?? null,
		// An empty feed suggests members to follow (#131)
		suggested: items.length || before ? [] : await suggestedMembers(db, viewerId)
	};
};
