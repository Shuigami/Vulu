import { json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { listEntries } from '#lib/server/library.ts';
import { searchMedia } from '#lib/server/search.ts';
import type { RequestHandler } from './$types';

/**
 * Command palette (#135): the viewer's works in progress matching the query (actions on them),
 * then the local catalogue (no provider call, like the header suggestions).
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	const q = url.searchParams.get('q')?.trim().slice(0, 200) ?? '';
	const [entries, works] = await Promise.all([
		locals.user
			? listEntries(db, locals.user.id, {
					status: 'in_progress',
					q: q || undefined,
					limit: q ? 4 : 3
				})
			: [],
		q.length >= 2 ? searchMedia(db, q, { limit: 5 }) : []
	]);
	return json({
		entries: entries.map((e) => ({
			id: e.id,
			mediaId: e.mediaId,
			type: e.type,
			title: e.title,
			posterUrl: e.posterUrl,
			progress: e.progress,
			totalUnits: e.totalUnits,
			score: e.score
		})),
		works: works.map(({ id, type, title, posterUrl, year }) => ({
			id,
			type,
			title,
			posterUrl,
			year
		}))
	});
};
