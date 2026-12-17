import { error, json } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { viewerId } from '#lib/server/guard.ts';
import { relatedWorks, similarWorks } from '#lib/server/related.ts';
import type { RequestHandler } from './$types';

/**
 * A media page's "Related" or "Similar" shelf (#173), `?shelf=related|similar`. Fetched by the
 * page once shown, so its own response never waits for the worker.
 */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const id = Number(params.id);
	const shelf = url.searchParams.get('shelf');
	if (!Number.isInteger(id) || id <= 0 || (shelf !== 'related' && shelf !== 'similar')) error(400);
	const pick = shelf === 'related' ? relatedWorks : similarWorks;
	try {
		return json(await pick(db, await getBoss(), id, viewerId(locals)));
	} catch (err) {
		console.error(`[media] ${shelf} works unavailable`, err);
		return json(null);
	}
};
