import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { countUnrated, listEntries } from '#lib/server/library.ts';
import { isMediaType } from '#lib/labels.ts';
import type { PageServerLoad } from './$types';

/** Finished works without a score, one at a time, the last watched first. */
const BATCH = 50;

export const load: PageServerLoad = async ({ url, locals }) => {
	const userId = requireUser(locals, url).id;
	const t = url.searchParams.get('type');
	const type = isMediaType(t) ? t : undefined;
	const [rows, total] = await Promise.all([
		listEntries(db, userId, { unrated: true, type, sort: 'seen', limit: BATCH }),
		countUnrated(db, userId, type)
	]);
	return {
		type,
		total,
		works: rows.map(({ mediaId, type, title, posterUrl, year }) => ({
			mediaId,
			type,
			title,
			posterUrl,
			year
		}))
	};
};
