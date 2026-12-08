import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import {
	countByStatus,
	countNotInterested,
	incrementProgress,
	LIBRARY_SORTS,
	listEntries,
	type LibrarySort
} from '#lib/server/library.ts';
import { episodeToRate, withSeasons } from '#lib/server/episodes.ts';
import { isEntryStatus, isMediaType } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

const PAGE_SIZE = 60;

export const load: PageServerLoad = async ({ url, locals }) => {
	const t = url.searchParams.get('type');
	const s = url.searchParams.get('status');
	const o = url.searchParams.get('sort');
	const type = isMediaType(t) ? t : undefined;
	const status = isEntryStatus(s) ? s : undefined;
	const sort = LIBRARY_SORTS.includes(o as LibrarySort) ? (o as LibrarySort) : 'updated';
	const favorite = url.searchParams.has('fav');
	// Works muted as "not interested" (#140)
	const muted = url.searchParams.has('muted');
	const q = url.searchParams.get('q')?.trim().slice(0, 100) || undefined;
	const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
	const [entries, counts, mutedCount] = await Promise.all([
		listEntries(db, requireUser(locals, url).id, {
			type,
			status,
			favorite,
			notInterested: muted || undefined,
			q,
			sort,
			limit: PAGE_SIZE,
			offset: (page - 1) * PAGE_SIZE
		}),
		countByStatus(db, requireUser(locals, url).id, { type, favorite }),
		countNotInterested(db, requireUser(locals, url).id)
	]);
	// Past the last page no row carries the count: the page then shows its empty state
	const total = entries[0]?.total ?? 0;
	return {
		counts,
		type,
		status,
		favorite,
		muted,
		mutedCount,
		sort,
		q,
		page,
		pages: Math.ceil(total / PAGE_SIZE),
		total,
		entries: await withSeasons(db, entries)
	};
};

export const actions: Actions = {
	increment: async ({ request, locals, url }) => {
		const entryId = Number((await request.formData()).get('entryId'));
		const userId = requireUser(locals, url).id;
		const change = await incrementProgress(db, userId, entryId);
		if (!change) error(404, messages(locals.locale).errors.entryNotFound);
		const { completed, score, mediaId, progress } = change;
		// The episode just seen, to rate (#123); a finished work is rated instead
		const episode = completed
			? null
			: await episodeToRate(db, userId, mediaId, { absolute: progress }, locals.locale);
		return { completed, score, episode };
	}
};
