import { error, json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { libraryPage, readFilters } from '#lib/server/library-views.ts';
import type { RequestHandler } from './$types';

/** The next page of the library, loaded while scrolling. */
export const GET: RequestHandler = async ({ url, locals }) => {
	if (!locals.user) error(401);
	const page = Number(url.searchParams.get('page'));
	if (!Number.isInteger(page) || page < 1) error(400);
	const filters = readFilters(url.searchParams);
	return json(await libraryPage(db, locals.user.id, filters, page, locals.locale));
};
