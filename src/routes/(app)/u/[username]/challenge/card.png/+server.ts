import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { challengeCard } from '#lib/server/cards/cards.ts';
import { loadImage, OG, pngResponse, renderPng } from '#lib/server/cards/render.ts';
import { challengeOf } from '#lib/server/challenges.ts';
import { ANONYMOUS_ID } from '#lib/server/guard.ts';
import { findUser } from '#lib/server/social.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

/** `?defi=<year>` is required. Always the signed-out view: the image is shared and cached. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const year = Number(url.searchParams.get('defi'));
	const user = await findUser(db, params.username, ANONYMOUS_ID);
	if (!user || !Number.isInteger(year)) error(404);
	const goals = await challengeOf(db, user.id, year, ANONYMOUS_ID);
	if (!goals.length) error(404);
	const card = challengeCard({
		t: messages(locals.locale),
		host: url.host,
		name: user.displayName || user.username,
		avatar: await loadImage(user.avatarUrl, url.origin),
		year,
		goals
	});
	return pngResponse(await renderPng(card, OG));
};
