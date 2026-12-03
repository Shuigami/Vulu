import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { challengeOf, challengeYears, GOAL_MAX, setGoals } from '#lib/server/challenges.ts';
import { requireUser } from '#lib/server/guard.ts';
import { currentMonth } from '#lib/server/calendar.ts';
import { dayKey, parseFilters, userStats } from '#lib/server/stats.ts';
import { MEDIA_TYPES, type MediaType } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const userId = requireUser(locals, url).id;
	// The challenge shown: this year, or next year (offered in December) with ?defi=
	const years = challengeYears();
	const asked = Number(url.searchParams.get('defi'));
	const year = years.includes(asked) ? asked : years[0];
	const [stats, challenge] = await Promise.all([
		userStats(db, userId, parseFilters(url.searchParams)),
		challengeOf(db, userId, year, userId)
	]);
	return {
		stats,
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
		const form = await request.formData();
		const year = Number(form.get('year'));
		const goals: Partial<Record<MediaType, number>> = {};
		for (const type of MEDIA_TYPES) {
			const raw = String(form.get(type) ?? '').trim();
			const goal = raw === '' ? 0 : Number(raw);
			if (!Number.isInteger(goal) || goal < 0 || goal > GOAL_MAX)
				return fail(400, { challengeError: messages(locals.locale).challenge.invalid });
			goals[type] = goal;
		}
		if (!challengeYears().includes(year))
			return fail(400, { challengeError: messages(locals.locale).challenge.invalid });
		await setGoals(db, userId, year, goals);
		return { challengeSaved: true };
	}
};
