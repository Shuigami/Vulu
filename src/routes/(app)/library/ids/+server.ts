import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { listEntries } from '#lib/server/library.ts';
import { entryFilters, readFilters } from '#lib/server/library-views.ts';
import type { RequestHandler } from './$types';

/** Every entry of the filter, for "Select all": loaded on the page or not. */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401);
	const rows = await listEntries(db, locals.user.id, entryFilters(readFilters(url.searchParams)));
	return json(rows.map(({ id, type, status }) => ({ id, type, status })));
};
