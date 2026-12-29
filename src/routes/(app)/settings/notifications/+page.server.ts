import { fail } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { dateFormat } from '#lib/server/calendar.ts';
import { calendarToken, setCalendarToken } from '#lib/server/ical.ts';
import { requireUser } from '#lib/server/guard.ts';
import { QUEUES, type PushTestJob } from '#lib/server/jobs.ts';
import { RELEASE_TIMINGS, setReleaseEmail, setReleaseTiming } from '#lib/server/notifications.ts';
import { pushDevices, removePushDevice } from '#lib/server/settings.ts';
import { setSocialKinds, socialOff } from '#lib/server/social-notifications.ts';
import { SOCIAL_KINDS } from '#lib/social-kinds.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const token = await calendarToken(db, requireUser(locals, url).id);
	const day = dateFormat(locals.locale, { dateStyle: 'medium' });
	const devices = await pushDevices(db, requireUser(locals, url).id);
	return {
		calendarUrl: token && `${url.origin}/ical/${token}.ics`,
		socialOff: await socialOff(db, requireUser(locals, url).id),
		devices: devices.map((d) => ({ id: d.id, service: d.service, added: day.format(d.createdAt) }))
	};
};

export const actions: Actions = {
	email: async ({ request, locals, url }) => {
		const form = await request.formData();
		await setReleaseEmail(db, requireUser(locals, url).id, form.get('releaseEmail') === 'on');
		return { saved: true };
	},
	timing: async ({ request, locals, url }) => {
		const asked = (await request.formData()).get('releaseTiming');
		const timing = RELEASE_TIMINGS.find((t) => t === asked);
		if (!timing) return fail(400);
		await setReleaseTiming(db, requireUser(locals, url).id, timing);
		return { saved: true };
	},
	social: async ({ request, locals, url }) => {
		const on = new Set((await request.formData()).getAll('kind'));
		const kinds = SOCIAL_KINDS.filter((k) => on.has(k));
		await setSocialKinds(db, requireUser(locals, url).id, kinds);
		return { saved: true };
	},
	/** The iCalendar feed: a new address (the old one stops), or none. */
	calendar: async ({ request, locals, url }) => {
		const on = (await request.formData()).get('on') === 'true';
		await setCalendarToken(db, requireUser(locals, url).id, on);
		return { saved: true };
	},
	testPush: async ({ locals, url }) => {
		const job: PushTestJob = { userId: requireUser(locals, url).id, locale: locals.locale };
		await (await getBoss()).send(QUEUES.pushTest, job);
		return { pushTestSent: true };
	},
	removeDevice: async ({ request, locals, url }) => {
		const id = Number((await request.formData()).get('id'));
		if (!Number.isInteger(id)) return fail(400);
		await removePushDevice(db, requireUser(locals, url).id, id);
		return { removed: true };
	}
};
