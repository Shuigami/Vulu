import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import {
	addToList,
	createList,
	LIST_NAME_MAX,
	recentListsFor,
	removeFromList
} from '#lib/server/lists.ts';
import { importResult } from '#lib/server/provider-import.ts';
import { catalogueId } from '#lib/server/work-menu.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

const parseId = (v: unknown) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

/** "Add to a list" of the long press menu: the member's lists, those that have the work are
 * marked (`?media=`, or `?provider=&externalId=`: it may have been imported since the card was drawn). */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401);
	const mediaId = await catalogueId(db, url.searchParams);
	return json({ mediaId, lists: await recentListsFor(db, locals.user.id, mediaId) });
};

/**
 * Puts a work in a list (`listId`, `on`) or in a new private one (`name`). The work is named like
 * on `/entry`: `mediaId`, or a provider result imported on the way.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401);
	const m = messages(locals.locale);
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body) error(400);
	const name = typeof body.name === 'string' ? body.name.trim() : null;
	if (name !== null && (!name || name.length > LIST_NAME_MAX))
		error(400, name ? m.lists.nameTooLong(LIST_NAME_MAX) : m.lists.nameRequired);

	let mediaId = parseId(body.mediaId);
	if (!mediaId) {
		const form = new FormData();
		for (const k of ['type', 'provider', 'externalId']) form.set(k, String(body[k] ?? ''));
		const imported = await importResult(form, locals.locale);
		if (typeof imported !== 'number') error(imported.status, m.search.importFailed);
		mediaId = imported;
	}
	const userId = locals.user.id;
	const listId = name
		? await createList(db, userId, { name, description: '', isPublic: false })
		: parseId(body.listId);
	if (!listId) error(400);
	const change = body.on === false ? removeFromList : addToList;
	if (!(await change(db, userId, listId, mediaId))) error(404);
	return json({ mediaId, lists: await recentListsFor(db, userId, mediaId) });
};
