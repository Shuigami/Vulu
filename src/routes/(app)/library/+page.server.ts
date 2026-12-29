import { error, fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { ANONYMOUS_ID, requireUser } from '#lib/server/guard.ts';
import {
	bulkStatus,
	countByStatus,
	countNotInterested,
	entryMedia,
	incrementProgress,
	LIBRARY_LENGTHS,
	LIBRARY_SORTS,
	libraryFacets,
	listEntries,
	type LibraryLength,
	type LibrarySort
} from '#lib/server/library.ts';
import { episodeToRate, withSeasons } from '#lib/server/episodes.ts';
import { addToList, listsOf } from '#lib/server/lists.ts';
import { dateFormat } from '#lib/server/calendar.ts';
import { isEntryStatus, isMediaType } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

const PAGE_SIZE = 60;
const VIEWS = ['grid', 'list'] as const;
type View = (typeof VIEWS)[number];
/** At most this many entries per multi-select action (#129). */
const BULK_MAX = 500;

/** The entry ids of a multi-select form, deduplicated; null when invalid. */
function entryIds(form: FormData) {
	const ids = [...new Set(form.getAll('entryId').map(Number))];
	return ids.length && ids.length <= BULK_MAX && ids.every((id) => Number.isInteger(id) && id > 0)
		? ids
		: null;
}

export const load: PageServerLoad = async ({ url, locals, cookies }) => {
	// Posters or a compact list (#129): `?view=` picks it, the cookie keeps it on this device
	const asked = url.searchParams.get('view');
	let view: View = VIEWS.find((v) => v === cookies.get('library-view')) ?? 'grid';
	if (VIEWS.includes(asked as View)) {
		view = asked as View;
		cookies.set('library-view', view, { path: '/', maxAge: 400 * 86_400, httpOnly: false });
	}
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
	// On the works themselves: a genre as the provider names it, a length, a decade
	const genre = url.searchParams.get('genre')?.slice(0, 60) || undefined;
	const l = url.searchParams.get('length');
	const length = l && Object.hasOwn(LIBRARY_LENGTHS, l) ? (l as LibraryLength) : undefined;
	const d = url.searchParams.get('decade');
	const decade = d && /^\d{3}0$/.test(d) ? Number(d) : undefined;
	const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
	// Signed out (#182): the page explains itself and asks to sign up, nothing to read
	if (!locals.user)
		return {
			signedOut: true,
			counts: await countByStatus(db, ANONYMOUS_ID, {}),
			type,
			status,
			favorite,
			muted,
			mutedCount: 0,
			genre,
			length,
			decade,
			facets: { genres: [], decades: [] },
			view,
			lists: [],
			sort,
			q,
			page: 1,
			pages: 0,
			total: 0,
			entries: []
		};
	const userId = requireUser(locals, url).id;
	const [entries, counts, mutedCount, lists, facets] = await Promise.all([
		listEntries(db, requireUser(locals, url).id, {
			type,
			genre,
			length,
			decade,
			status,
			favorite,
			notInterested: muted || undefined,
			q,
			sort,
			limit: PAGE_SIZE,
			offset: (page - 1) * PAGE_SIZE
		}),
		countByStatus(db, requireUser(locals, url).id, { type, genre, length, decade, favorite }),
		countNotInterested(db, requireUser(locals, url).id),
		listsOf(db, userId, userId),
		libraryFacets(db, userId, type)
	]);
	const day = dateFormat(locals.locale, { day: 'numeric', month: 'short', year: 'numeric' });
	// Past the last page no row carries the count: the page then shows its empty state
	const total = entries[0]?.total ?? 0;
	return {
		signedOut: false,
		counts,
		type,
		status,
		favorite,
		muted,
		mutedCount,
		genre,
		length,
		decade,
		facets,
		view,
		lists: lists.map((l) => ({ id: l.id, name: l.name })),
		sort,
		q,
		page,
		pages: Math.ceil(total / PAGE_SIZE),
		total,
		entries: (await withSeasons(db, entries, locals.locale)).map(({ updatedAt, ...e }) => ({
			...e,
			activity: day.format(updatedAt)
		}))
	};
};

export const actions: Actions = {
	// Multi-select (#129): one status for every selected entry
	bulkStatus: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const ids = entryIds(form);
		const status = form.get('status');
		const m = messages(locals.locale).errors;
		if (!ids || !isEntryStatus(status)) return fail(400, { message: m.invalidStatus });
		return { changed: await bulkStatus(db, userId, ids, status, form.has('before')) };
	},
	// Multi-select (#129): every selected work into one of the user's lists
	bulkList: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const ids = entryIds(form);
		const listId = Number(form.get('listId'));
		if (!ids || !Number.isInteger(listId)) return fail(400);
		for (const mediaId of await entryMedia(db, userId, ids))
			if (!(await addToList(db, userId, listId, mediaId))) return fail(404);
		return { added: true };
	},
	increment: async ({ request, locals, url }) => {
		const entryId = Number((await request.formData()).get('entryId'));
		const userId = requireUser(locals, url).id;
		const change = await incrementProgress(db, userId, entryId);
		if (!change) error(404, messages(locals.locale).errors.entryNotFound);
		const { completed, score, mediaId, progress, undo } = change;
		// The episode just seen, to rate (#123); a finished work is rated instead
		const episode = completed
			? null
			: await episodeToRate(db, userId, mediaId, { absolute: progress }, locals.locale);
		return { completed, score, episode, undo };
	}
};
