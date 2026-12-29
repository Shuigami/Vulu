import { fail } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { dateFormat } from '#lib/server/calendar.ts';
import { requireUser } from '#lib/server/guard.ts';
import { QUEUES, type PushTestJob } from '#lib/server/jobs.ts';
import { RELEASE_TIMINGS, setReleaseEmail, setReleaseTiming } from '#lib/server/notifications.ts';
import { pushDevices, removePushDevice } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const day = dateFormat(locals.locale, { dateStyle: 'medium' });
	const devices = await pushDevices(db, requireUser(locals, url).id);
	return {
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
