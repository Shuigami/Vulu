import { fail, redirect } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import {
	createList,
	listsOf,
	parseListInput,
	popularLists,
	recentLists
} from '#lib/server/lists.ts';
import type { Actions, PageServerLoad } from './$types';

const withOwner = <T extends { displayName: string | null; username: string }>(l: T) => ({
	...l,
	owner: l.displayName || l.username
});

export const load: PageServerLoad = async ({ locals }) => {
	// Signed out (#182): what members share, and a prompt to make one's own
	if (!locals.user) {
		const [popular, recent] = await Promise.all([popularLists(db, 12), recentLists(db, 12)]);
		const liked = new Set(popular.map((l) => l.id));
		return {
			signedOut: true,
			lists: [],
			popular: popular.map(withOwner),
			recent: recent.filter((l) => !liked.has(l.id)).map(withOwner)
		};
	}
	return {
		signedOut: false,
		lists: await listsOf(db, locals.user.id, locals.user.id),
		popular: [],
		recent: []
	};
};

export const actions: Actions = {
	create: async ({ request, locals, url }) => {
		const input = parseListInput(await request.formData(), locals.locale);
		if (typeof input === 'string') return fail(400, { error: input });
		const id = await createList(db, requireUser(locals, url).id, input);
		redirect(303, `/lists/${id}`);
	}
};
