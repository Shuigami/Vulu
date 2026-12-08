import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { parseOfflineActions, replayOffline } from '#lib/server/offline.ts';
import type { RequestHandler } from './$types';

/** Changes made without a connection (#133), replayed once each (dedup keys). */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401);
	const actions = parseOfflineActions(await request.json().catch(() => null));
	if (!actions) error(400);
	return json(await replayOffline(db, locals.user.id, actions));
};
