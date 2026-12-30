import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/app.ts';
import { requireUser, viewerId } from '#lib/server/guard.ts';
import { media } from '#lib/server/db/schema.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { isMediaType } from '#lib/labels.ts';
import {
	addToList,
	copyList,
	deleteList,
	getList,
	likeList,
	listStarters,
	LIST_SORTS,
	moveInList,
	type ListSort,
	parseListInput,
	placeInList,
	removeFromList,
	updateList
} from '#lib/server/lists.ts';
import { searchMedia } from '#lib/server/search.ts';
import type { Actions, PageServerLoad } from './$types';

const parseId = (raw: string, locale: Locale) => {
	const id = Number(raw);
	if (!Number.isInteger(id) || id <= 0) error(404, messages(locale).errors.listNotFound);
	return id;
};

export const load: PageServerLoad = async ({ params, url, locals }) => {
	const o = url.searchParams.get('sort');
	const sort = LIST_SORTS.includes(o as ListSort) ? (o as ListSort) : 'position';
	const t = url.searchParams.get('type');
	const type = isMediaType(t) ? t : null;
	const list = await getList(db, parseId(params.id, locals.locale), viewerId(locals), sort);
	if (!list) error(404, messages(locals.locale).errors.listNotFound);
	// Owner only: search the catalogue to add works without leaving the list
	const q = (list.isOwner && url.searchParams.get('q')?.trim().slice(0, 100)) || '';
	const results = q ? await searchMedia(db, q, { limit: 12 }) : [];
	// An empty list offers works of its owner's library, added in one tap
	const starters = list.isOwner && !list.items.length ? await listStarters(db, list.ownerId) : [];
	return { list, q, sort, type, results, starters };
};

export const actions: Actions = {
	update: async ({ params, request, locals, url }) => {
		const input = parseListInput(await request.formData(), locals.locale);
		if (typeof input === 'string') return fail(400, { error: input });
		if (
			!(await updateList(db, requireUser(locals, url).id, parseId(params.id, locals.locale), input))
		)
			error(404);
		return { saved: true };
	},
	add: async ({ params, request, locals, url }) => {
		const mediaId = Number((await request.formData()).get('mediaId'));
		if (!Number.isInteger(mediaId) || mediaId <= 0) return fail(400);
		if (!(await db.$count(media, eq(media.id, mediaId)))) return fail(404);
		await addToList(db, requireUser(locals, url).id, parseId(params.id, locals.locale), mediaId);
	},
	remove: async ({ params, request, locals, url }) => {
		const mediaId = Number((await request.formData()).get('mediaId'));
		if (!Number.isInteger(mediaId)) return fail(400);
		await removeFromList(
			db,
			requireUser(locals, url).id,
			parseId(params.id, locals.locale),
			mediaId
		);
	},
	// Ranked lists (#78): one rank up or down, or to a given rank
	move: async ({ params, request, locals, url }) => {
		const form = await request.formData();
		const mediaId = Number(form.get('mediaId'));
		if (!Number.isInteger(mediaId)) return fail(400);
		const id = parseId(params.id, locals.locale);
		const userId = requireUser(locals, url).id;
		// The arrows, else a rank: typed, or where the work was dropped
		const rank = Number(form.get('rank'));
		if (!form.has('up') && (!Number.isInteger(rank) || rank < 1)) return fail(400);
		const moved = form.has('up')
			? await moveInList(db, userId, id, mediaId, form.get('up') === 'true')
			: await placeInList(db, userId, id, mediaId, rank);
		if (!moved) error(404);
	},
	like: async ({ params, request, locals, url }) => {
		const like = (await request.formData()).get('like') === 'true';
		const id = parseId(params.id, locals.locale);
		if (!(await likeList(db, requireUser(locals, url).id, id, like)))
			error(404, messages(locals.locale).errors.listNotFound);
	},
	// Someone else's list into a private one of the viewer's own (#82)
	copy: async ({ params, locals, url }) => {
		const id = await copyList(db, requireUser(locals, url).id, parseId(params.id, locals.locale));
		if (!id) error(404, messages(locals.locale).errors.listNotFound);
		redirect(303, `/lists/${id}`);
	},
	delete: async ({ params, locals, url }) => {
		if (!(await deleteList(db, requireUser(locals, url).id, parseId(params.id, locals.locale))))
			error(404);
		redirect(303, '/lists');
	}
};
