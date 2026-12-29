import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { parsePlaceUndo } from '#lib/server/books.ts';
import { undoChange } from '#lib/server/library.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

/** Takes back a +1 made a few seconds ago: `{ entryId, undo }`, as the change returned it. */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401);
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const undo = parsePlaceUndo(body?.undo);
	const entryId = Number(body?.entryId);
	if (!undo || !Number.isInteger(entryId)) error(400);
	if (!(await undoChange(db, locals.user.id, entryId, undo)))
		error(404, messages(locals.locale).errors.entryNotFound);
	return json({ ok: true });
};
