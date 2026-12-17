import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { setNotInterested } from '#lib/server/library.ts';
import { mutedWorks } from '#lib/server/settings.ts';
import { preferences } from '../preferences.server';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => ({
	muted: await mutedWorks(db, requireUser(locals, url).id)
});

export const actions: Actions = {
	preferences,
	unmute: async ({ request, locals, url }) => {
		const entryId = Number((await request.formData()).get('entryId'));
		if (!Number.isInteger(entryId)) return fail(400);
		const ok = await setNotInterested(db, requireUser(locals, url).id, entryId, false);
		return ok ? { unmuted: true } : fail(404);
	}
};
