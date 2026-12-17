import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { history, parseCursor, parseHistoryFilters } from '#lib/server/history.ts';
import { deleteEvents } from '#lib/server/library.ts';
import { dayKey } from '#lib/server/stats.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const userId = requireUser(locals, url).id;
	const filters = parseHistoryFilters(url.searchParams);
	const after = parseCursor(url.searchParams.get('after'));
	return {
		filters,
		older: !!after,
		...(await history(db, userId, filters, after)),
		today: dayKey(new Date())
	};
};

export const actions: Actions = {
	// A row deleted from the history, like from a work's journal (#164): the events only
	forget: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const mediaId = Number(form.get('mediaId'));
		const ids = String(form.get('ids') ?? '')
			.split(',')
			.map(Number);
		if (
			!Number.isInteger(mediaId) ||
			!ids.length ||
			ids.length > 500 ||
			!ids.every((n) => Number.isInteger(n) && n > 0)
		)
			return fail(400);
		if (!(await deleteEvents(db, userId, mediaId, ids))) return fail(404);
	}
};
