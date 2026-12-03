import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { nowCard, NOW } from '#lib/server/cards/cards.ts';
import { loadImage, renderPng } from '#lib/server/cards/render.ts';
import { ANONYMOUS_ID } from '#lib/server/guard.ts';
import { nowInProgress } from '#lib/server/social.ts';
import { isLocale, messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

/**
 * "Now watching / reading" widget (#79), embedded in other sites (Discord, GitHub READMEs,
 * forums): always the signed-out view, `?lang=en|fr` since those embeds send no cookie.
 */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const now = await nowInProgress(db, params.username, ANONYMOUS_ID);
	if (!now) error(404);
	const lang = url.searchParams.get('lang');
	const [avatar, ...posters] = await Promise.all([
		loadImage(now.user.avatarUrl, url.origin),
		...now.items.map((i) => loadImage(i.posterUrl, url.origin))
	]);
	const png = await renderPng(
		nowCard({
			t: messages(isLocale(lang) ? lang : locals.locale),
			host: url.host,
			name: now.user.displayName || now.user.username,
			username: now.user.username,
			avatar,
			items: now.items.map((i, n) => ({ ...i, poster: posters[n] }))
		}),
		NOW
	);
	// Short cache: it follows progress; image proxies (GitHub's camo) honour it
	return new Response(png as BodyInit, {
		headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=900', vary: 'cookie' }
	});
};
