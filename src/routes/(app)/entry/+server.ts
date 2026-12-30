import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { importResult } from '#lib/server/provider-import.ts';
import { catalogueId, menuEntry, muteWork, setWorkStatus } from '#lib/server/work-menu.ts';
import { dismissWork, isDismissed } from '#lib/server/suggestions.ts';
import { provider } from '#lib/server/db/schema.ts';
import { isEntryStatus } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

const parseId = (v: unknown) => {
	const n = Number(v);
	return Number.isInteger(n) && n > 0 ? n : null;
};

/** The long press menu on any work (#151): the viewer's entry for `?media=`, or for a
 * provider result (`?provider=&externalId=`) imported since its card was drawn; null if none. */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) return json({ signedIn: false, mediaId: null, entry: null, dismissed: false });
	const mediaId = await catalogueId(db, url.searchParams);
	if (!mediaId) return json({ signedIn: true, mediaId, entry: null, dismissed: false });
	const [entry, dismissed] = await Promise.all([
		menuEntry(db, locals.user.id, mediaId),
		isDismissed(db, locals.user.id, mediaId)
	]);
	return json({ signedIn: true, mediaId, entry, dismissed });
};

/**
 * A choice in that menu: `status` (adds the work when it is not in the library), `mute`, or
 * `dismiss` ("Not for me" on a suggestion, #176, never imports it), on
 * `mediaId`, or on a provider result (`type`, `provider`, `externalId`) imported on the way.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) error(401);
	const m = messages(locals.locale);
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!body) error(400);

	let mediaId = parseId(body.mediaId);
	if (typeof body.dismiss === 'boolean') {
		const p = provider.enumValues.find((v) => v === body.provider);
		const externalId = typeof body.externalId === 'string' ? body.externalId.slice(0, 64) : '';
		const work = mediaId ? { mediaId } : p && externalId ? { provider: p, externalId } : null;
		if (!work) error(400);
		if (!(await dismissWork(db, locals.user.id, work, body.dismiss)))
			error(404, m.errors.invalidWork);
		return json({ dismissed: body.dismiss });
	}
	if (!mediaId) {
		const form = new FormData();
		for (const k of ['type', 'provider', 'externalId']) form.set(k, String(body[k] ?? ''));
		const imported = await importResult(form, locals.locale);
		if (typeof imported !== 'number') error(imported.status, m.search.importFailed);
		mediaId = imported;
	}

	if (typeof body.mute === 'boolean') {
		if (!(await muteWork(db, locals.user.id, mediaId, body.mute)))
			error(404, m.errors.entryNotFound);
		return json({ mediaId });
	}
	if (!isEntryStatus(body.status)) error(400, m.errors.invalidStatus);
	const change = await setWorkStatus(
		db,
		locals.user.id,
		mediaId,
		body.status,
		body.guessWhen === true ? 'guess' : body.before === true
	);
	if (!change) error(404, m.errors.invalidWork);
	return json(change);
};
