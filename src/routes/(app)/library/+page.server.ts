import { error, fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { ANONYMOUS_ID, requireUser } from '#lib/server/guard.ts';
import {
	bulkStatus,
	countByStatus,
	countNotInterested,
	countUnrated,
	entryMedia,
	incrementProgress,
	libraryFacets
} from '#lib/server/library.ts';
import {
	deleteLibraryView,
	LIBRARY_PAGE,
	libraryPage,
	libraryViews,
	readFilters,
	saveLibraryView
} from '#lib/server/library-views.ts';
import { episodeToRate } from '#lib/server/episodes.ts';
import { addToList, listsOf } from '#lib/server/lists.ts';
import { isEntryStatus } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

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
	const filters = readFilters(url.searchParams);
	const page = Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1));
	// Signed out (#182): the page explains itself and asks to sign up, nothing to read
	if (!locals.user)
		return {
			signedOut: true,
			counts: await countByStatus(db, ANONYMOUS_ID, {}),
			...filters,
			mutedCount: 0,
			unratedCount: 0,
			views: [],
			facets: { genres: [], decades: [] },
			view,
			lists: [],
			page: 1,
			pages: 0,
			total: 0,
			entries: []
		};
	const userId = requireUser(locals, url).id;
	const [{ entries, total }, counts, mutedCount, unratedCount, lists, facets, views] =
		await Promise.all([
			libraryPage(db, userId, filters, page, locals.locale),
			countByStatus(db, userId, filters),
			countNotInterested(db, userId),
			countUnrated(db, userId, filters.type),
			listsOf(db, userId, userId),
			libraryFacets(db, userId, filters.type),
			libraryViews(db, userId)
		]);
	return {
		signedOut: false,
		counts,
		...filters,
		mutedCount,
		unratedCount,
		views,
		facets,
		view,
		lists: lists.map((l) => ({ id: l.id, name: l.name })),
		page,
		pages: Math.ceil(total / LIBRARY_PAGE),
		total,
		entries
	};
};

export const actions: Actions = {
	/** The current filters under a name, shown first in the filter row. */
	saveView: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const name = String(form.get('name') ?? '');
		if (!(await saveLibraryView(db, userId, name, String(form.get('query') ?? ''))))
			return fail(400, { message: messages(locals.locale).library.viewFailed });
	},
	deleteView: async ({ request, locals, url }) => {
		const name = String((await request.formData()).get('name') ?? '');
		await deleteLibraryView(db, requireUser(locals, url).id, name);
	},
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
