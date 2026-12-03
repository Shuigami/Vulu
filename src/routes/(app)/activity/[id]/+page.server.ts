import { error, fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser, viewerId } from '#lib/server/guard.ts';
import { addComment, deleteComment, feed, feedView, react } from '#lib/server/social.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

// One feed event (#80), and the reactions and comments the feeds post here
const parseId = (raw: string, locale: Locale) => {
	const id = Number(raw);
	if (!Number.isInteger(id) || id <= 0) error(404, messages(locale).errors.eventNotFound);
	return id;
};

export const load: PageServerLoad = async ({ params, locals }) => {
	const { items } = await feed(db, {
		viewerId: viewerId(locals),
		eventId: parseId(params.id, locals.locale)
	});
	if (!items.length) error(404, messages(locals.locale).errors.eventNotFound);
	return { items: feedView(items, locals.locale) };
};

export const actions: Actions = {
	react: async ({ params, request, locals, url }) => {
		const emoji = String((await request.formData()).get('emoji') ?? '');
		const ok = await react(
			db,
			requireUser(locals, url).id,
			parseId(params.id, locals.locale),
			emoji || null
		);
		if (!ok) return fail(400);
	},
	comment: async ({ params, request, locals, url }) => {
		const body = String((await request.formData()).get('body') ?? '');
		const ok = await addComment(
			db,
			requireUser(locals, url).id,
			parseId(params.id, locals.locale),
			body
		);
		if (!ok) return fail(400, { commentError: messages(locals.locale).feed.commentInvalid });
	},
	deleteComment: async ({ request, locals, url }) => {
		const commentId = Number((await request.formData()).get('commentId'));
		if (
			!Number.isInteger(commentId) ||
			!(await deleteComment(db, requireUser(locals, url).id, commentId))
		)
			return fail(404);
	}
};
