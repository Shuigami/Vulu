import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { listEntries } from '#lib/server/library.ts';
import { isMediaType } from '#lib/labels.ts';
import type { PageServerLoad } from './$types';

/** Finished works without a date, to be dated in a row. */
const BATCH = 50;

export const load: PageServerLoad = async ({ url, locals }) => {
	const userId = requireUser(locals, url).id;
	const types = url.searchParams.getAll('type').filter(isMediaType);
	const rows = await listEntries(db, userId, {
		undated: true,
		types,
		sort: 'added',
		limit: BATCH
	});
	return {
		total: rows[0]?.total ?? 0,
		works: rows.map(({ mediaId, type, title, posterUrl, year, startDate }) => ({
			mediaId,
			type,
			title,
			posterUrl,
			year,
			startDate
		}))
	};
};
