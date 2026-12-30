import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { challengeOf, challengeYears, readGoals, setGoals } from '#lib/server/challenges.ts';
import { requireUser } from '#lib/server/guard.ts';
import { currentMonth } from '#lib/server/calendar.ts';
import { countUndated } from '#lib/server/library.ts';
import { dayKey, defaultPeriod, parseFilters, userStats } from '#lib/server/stats.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const userId = requireUser(locals, url).id;
	// The challenge shown: this year, or next year (offered in December) with ?defi=
	const years = challengeYears();
	const asked = Number(url.searchParams.get('defi'));
	const year = years.includes(asked) ? asked : years[0];
	const all = await countUndated(db, userId);
	const period = defaultPeriod(all);
	const filters = parseFilters(url.searchParams, new Date(), period);
	const [stats, { undated }, challenge] = await Promise.all([
		userStats(db, userId, filters),
		filters.types.length ? countUndated(db, userId, filters.types) : all,
		challengeOf(db, userId, year, userId)
	]);
	return {
		stats,
		defaultPeriod: period,
		/** Finished works without a date, of the types shown. */
		undated,
		today: dayKey(new Date()),
		thisMonth: currentMonth(),
		challenge,
		challengeYear: year,
		challengeYears: years
	};
};

export const actions: Actions = {
	challenge: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const posted = readGoals(await request.formData());
		if (!posted) return fail(400, { challengeError: messages(locals.locale).challenge.invalid });
		await setGoals(db, userId, posted.year, posted.goals);
		return { challengeSaved: true };
	}
};
