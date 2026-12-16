import { error, json } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { bookEditions } from '#lib/server/books.ts';
import type { RequestHandler } from './$types';

/** A book's editions (#168) for the picker: through the worker, cached a day. */
export const GET: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	if (!Number.isInteger(id) || id <= 0) error(404);
	const editions = await bookEditions(db, await getBoss(), id).catch((err) => {
		console.error('[editions] provider unavailable', err);
		return undefined;
	});
	if (editions === undefined) error(503);
	return json({ editions: editions ?? [] });
};
