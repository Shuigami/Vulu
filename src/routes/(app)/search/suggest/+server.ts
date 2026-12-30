import { json } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { db, getBoss } from '#lib/server/app.ts';
import { libraryEntries } from '#lib/server/db/schema.ts';
import { searchMedia, searchProviderType } from '#lib/server/search.ts';
import { isMediaType } from '#lib/labels.ts';
import { bestOf, suggestionRank } from '#lib/relevance.ts';
import type { RequestHandler } from './$types';

/** Provider results suggested per type. */
const PER_TYPE = 3;

/**
 * Header search suggestions: the local catalogue at once (`?type=`, #169), or with `?from=<type>`
 * the best results of that type's provider not in the catalogue yet, through the worker.
 */
export const GET: RequestHandler = async ({ url, locals, request }) => {
	const q = url.searchParams.get('q')?.trim().slice(0, 200) ?? '';
	if (q.length < 2) return json([]);

	const from = url.searchParams.get('from');
	if (isMediaType(from)) {
		const { results } = await getBoss()
			// The next keystroke aborts the request: its job must not queue up
			.then((boss) =>
				searchProviderType(db, boss, q, from, { signal: request.signal, quick: from === 'book' })
			)
			.catch(() => ({ results: [] }));
		return json(
			bestOf(q, results, PER_TYPE).map((r) => ({
				id: null,
				provider: r.provider,
				externalId: r.externalId,
				type: r.type,
				title: r.title,
				posterUrl: r.posterUrl,
				year: r.year,
				status: null,
				/** To place it among the other types' results. */
				rank: suggestionRank(q, r)
			}))
		);
	}

	const type = url.searchParams.get('type');
	const results = await searchMedia(db, q, {
		limit: 6,
		type: isMediaType(type) ? type : undefined
	});
	const mine =
		locals.user && results.length
			? await db
					.select({ mediaId: libraryEntries.mediaId, status: libraryEntries.status })
					.from(libraryEntries)
					.where(
						and(
							eq(libraryEntries.userId, locals.user.id),
							inArray(
								libraryEntries.mediaId,
								results.map((r) => r.id)
							)
						)
					)
			: [];
	const status = new Map(mine.map((e) => [e.mediaId, e.status]));
	return json(
		results.map(({ id, type, title, posterUrl, year }) => ({
			id,
			type,
			title,
			posterUrl,
			year,
			status: status.get(id) ?? null
		}))
	);
};
