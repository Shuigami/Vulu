import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { getCover } from '#lib/server/books.ts';
import { viewerId } from '#lib/server/guard.ts';
import type { RequestHandler } from './$types';

// A reader's photo of their book: seen wherever their entry is (their profile too, when public).
export const GET: RequestHandler = async ({ params, locals }) => {
	const id = Number(params.id);
	if (!Number.isSafeInteger(id) || id <= 0) error(404);
	const cover = await getCover(db, id, viewerId(locals));
	if (!cover) error(404);
	return new Response(new Uint8Array(cover.data), {
		headers: {
			'content-type': cover.contentType,
			// The URL carries a version (?v=), so a new photo is a new URL
			'cache-control': 'private, max-age=31536000, immutable',
			'x-content-type-options': 'nosniff'
		}
	});
};
