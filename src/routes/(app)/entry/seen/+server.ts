import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { changeEntry } from '#lib/server/library.ts';
import type { RequestHandler } from './$types';

/**
 * "Seen" on a release notification (service worker): an episode moves the progress up to `to`,
 * a movie (`to` null) is completed. Refused when that would now cover more than the `count`
 * episodes the notification was about: the page then asks.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401);
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const entryId = Number(body?.entryId);
	const to = body?.to === null ? null : Number(body?.to);
	const count = Number(body?.count);
	if (!Number.isInteger(entryId) || (to !== null && !(Number.isInteger(to) && to > 0))) error(400);
	let behind = false;
	const change = await changeEntry(db, locals.user.id, entryId, (e) => {
		if (to === null) return { status: 'completed' };
		behind = to - e.progress > count;
		return behind ? {} : { progress: Math.max(e.progress, to) };
	});
	if (!change) error(404);
	if (behind) error(409);
	return json({ progress: change.progress, completed: change.completed });
};
