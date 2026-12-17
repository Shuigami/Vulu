import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { challengeOf, readGoals, setGoals } from '#lib/server/challenges.ts';
import { requireUser } from '#lib/server/guard.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, parent }) => {
	const userId = requireUser(locals, url).id;
	const { goals } = await parent();
	return { challenge: await challengeOf(db, userId, goals.year, userId) };
};

export const actions: Actions = {
	challenge: async ({ request, locals, url }) => {
		const posted = readGoals(await request.formData());
		if (!posted) return fail(400, { challengeError: messages(locals.locale).challenge.invalid });
		await setGoals(db, requireUser(locals, url).id, posted.year, posted.goals);
		return { challengeSaved: true };
	}
};
