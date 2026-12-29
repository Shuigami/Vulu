import { json } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { matchTypes, unmatchedRow } from '#lib/server/imports/match.ts';
import { searchMedia, searchProviderType } from '#lib/server/search.ts';
import { byRelevance } from '#lib/relevance.ts';
import type { MediaType } from '#lib/labels.ts';
import type { RequestHandler } from './$types';

const SHOWN = 4;

/** The title, then without its last words: sources add subtitles and seasons providers do not know. */
function wordings(q: string) {
	const words = q.split(/\s+/);
	return [0, 1, 2]
		.flatMap((n) => (words.length - n >= 1 ? [words.slice(0, words.length - n)] : []))
		.map((w) => w.join(' '));
}

async function look(q: string, types: MediaType[], signal: AbortSignal) {
	const local = (await searchMedia(db, q, { limit: 10 })).filter((r) => types.includes(r.type));
	const found = local.map(({ id, type, title, posterUrl, year }) => ({
		mediaId: id as number | null,
		provider: null as string | null,
		externalId: null as string | null,
		type,
		title,
		posterUrl,
		year
	}));
	if (found.length < SHOWN) {
		const parts = await getBoss()
			.then((boss) =>
				Promise.all(types.map((t) => searchProviderType(db, boss, q, t, { signal: signal })))
			)
			.catch(() => []);
		found.push(
			...parts.flatMap((p) =>
				p.results.map(({ provider, externalId, type, title, posterUrl, year }) => ({
					mediaId: null,
					provider,
					externalId,
					type,
					title,
					posterUrl,
					year
				}))
			)
		);
	}
	return found;
}

/**
 * Works an unmatched import row may be: the catalogue's, then the providers'. `?q=` when the
 * member words it differently.
 */
export const GET: RequestHandler = async ({ locals, url, request }) => {
	const userId = requireUser(locals, url).id;
	const row = await unmatchedRow(
		db,
		userId,
		Number(url.searchParams.get('job')) || 0,
		url.searchParams.get('row') ?? ''
	);
	if (!row) return json([]);
	const q = (url.searchParams.get('q')?.trim() || row.query || row.label).slice(0, 200);
	const types = matchTypes(row.type);
	for (const tried of wordings(q)) {
		const found = await look(tried, types, request.signal);
		if (found.length) return json(byRelevance(tried, found).slice(0, SHOWN));
	}
	return json([]);
};
