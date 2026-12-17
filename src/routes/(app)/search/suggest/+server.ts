import { json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { searchMedia } from '#lib/server/search.ts';
import { isMediaType } from '#lib/labels.ts';
import type { RequestHandler } from './$types';

/** Header search suggestions: the local catalogue only (fast, no provider call), `?type=` (#169). */
export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams.get('q')?.trim().slice(0, 200) ?? '';
	if (q.length < 2) return json([]);
	const type = url.searchParams.get('type');
	const results = await searchMedia(db, q, {
		limit: 6,
		type: isMediaType(type) ? type : undefined
	});
	return json(
		results.map(({ id, type, title, posterUrl, year }) => ({ id, type, title, posterUrl, year }))
	);
};
