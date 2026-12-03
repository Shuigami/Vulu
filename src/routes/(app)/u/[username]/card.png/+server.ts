import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { profileCard } from '#lib/server/cards/cards.ts';
import { loadImage, OG, pngResponse, renderPng, STORY } from '#lib/server/cards/render.ts';
import { profileStory } from '#lib/server/cards/stories.ts';
import { ANONYMOUS_ID } from '#lib/server/guard.ts';
import { profileByUsername } from '#lib/server/social.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

// `?format=story` for 1080x1920. Always the signed-out view: the image is shared and cached
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const p = await profileByUsername(db, params.username, ANONYMOUS_ID);
	if (!p) error(404);
	const favorites = p.favorites.slice(0, 3);
	const [avatar, ...posters] = await Promise.all([
		loadImage(p.user.avatarUrl, url.origin),
		...favorites.map((f) => loadImage(f.posterUrl, url.origin))
	]);
	const name = p.user.displayName || p.user.username;
	const story = url.searchParams.get('format') === 'story';
	const data = {
		t: messages(locals.locale),
		host: url.host,
		footer: `${url.host}/u/${p.user.username}`,
		name,
		username: p.user.username,
		avatar,
		followers: p.followers,
		completed: p.completed,
		favorites: favorites.map((f, i) => ({ title: f.title, poster: posters[i] }))
	};
	return pngResponse(
		await renderPng(story ? profileStory(data) : profileCard(data), story ? STORY : OG)
	);
};
