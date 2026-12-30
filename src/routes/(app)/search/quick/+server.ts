import { json } from '@sveltejs/kit';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, getBoss } from '#lib/server/app.ts';
import { libraryEntries, media } from '#lib/server/db/schema.ts';
import { entryTotalSql } from '#lib/server/library.ts';
import { searchMedia, searchProviders } from '#lib/server/search.ts';
import { withoutMarkdown } from '#lib/markdown.ts';
import { isMediaType } from '#lib/labels.ts';
import type { RequestHandler } from './$types';

/**
 * Quick-add search: the local catalogue, with what the dialog previews (overview, total units)
 * and the viewer's own entry when the title is already in their library.
 */
export const GET: RequestHandler = async ({ url, locals, request }) => {
	const q = url.searchParams.get('q')?.trim().slice(0, 200) ?? '';
	const t = url.searchParams.get('type');
	const type = isMediaType(t) ? t : undefined;
	if (q.length < 2) return json([]);

	// `remote`: provider results not yet in the catalogue, asked for when the local ones are few;
	// `first`: without waiting for the BnF
	if (url.searchParams.has('remote')) {
		const { results } = await getBoss()
			// Each keystroke aborts the previous fetch: drop its jobs so they do not queue up
			.then((boss) =>
				searchProviders(db, boss, q, type, {
					signal: request.signal,
					quick: url.searchParams.has('first')
				})
			)
			.catch(() => ({ results: [] }));
		return json(
			results.slice(0, 12).map(({ provider, externalId, type, title, posterUrl, year }) => ({
				id: null,
				provider,
				externalId,
				type,
				title,
				posterUrl,
				year,
				overview: null,
				totalUnits: null,
				entry: null
			}))
		);
	}

	const results = await searchMedia(db, q, { limit: 9, type });
	if (!results.length) return json([]);
	const ids = results.map((r) => r.id);
	const [details, entries] = await Promise.all([
		db
			.select({
				id: media.id,
				overview: sql<
					string | null
				>`coalesce(${media.extra} #>> ${`{i18n,${locals.locale},overview}`}, ${media.overview})`,
				totalUnits: media.totalUnits
			})
			.from(media)
			.where(inArray(media.id, ids)),
		locals.user
			? db
					.select({
						mediaId: libraryEntries.mediaId,
						status: libraryEntries.status,
						progress: libraryEntries.progress,
						bookUnit: libraryEntries.bookUnit,
						total: entryTotalSql
					})
					.from(libraryEntries)
					.innerJoin(media, eq(media.id, libraryEntries.mediaId))
					.where(
						and(eq(libraryEntries.userId, locals.user.id), inArray(libraryEntries.mediaId, ids))
					)
			: []
	]);
	const detail = new Map(details.map((d) => [d.id, d]));
	const entry = new Map(entries.map((e) => [e.mediaId, e]));
	return json(
		results.map(({ id, type, title, posterUrl, year }) => ({
			id,
			type,
			title,
			posterUrl,
			year,
			overview: withoutMarkdown(detail.get(id)?.overview ?? '') || null,
			totalUnits: entry.has(id) ? entry.get(id)!.total : (detail.get(id)?.totalUnits ?? null),
			entry: entry.get(id) ?? null
		}))
	);
};
