import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { listCard } from '#lib/server/cards/cards.ts';
import { loadImage, OG, pngResponse, renderPng, STORY } from '#lib/server/cards/render.ts';
import { listStory } from '#lib/server/cards/stories.ts';
import { ANONYMOUS_ID } from '#lib/server/guard.ts';
import { getList } from '#lib/server/lists.ts';
import { messages } from '#lib/i18n/index.ts';
import type { RequestHandler } from './$types';

/** `?format=story` for 1080x1920. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const id = Number(params.id);
	const list = Number.isInteger(id) && id > 0 ? await getList(db, id, ANONYMOUS_ID) : null;
	if (!list) error(404);
	const story = url.searchParams.get('format') === 'story';
	const shown = list.items.slice(0, story && list.isRanked ? 12 : 9);
	const posters = await Promise.all(shown.map((i) => loadImage(i.posterUrl, url.origin)));
	const data = {
		t: messages(locals.locale),
		host: url.host,
		footer: `${url.host}/lists/${list.id}`,
		name: list.name,
		owner: list.username,
		count: list.items.length,
		isRanked: list.isRanked,
		posters: shown.map((i, n) => ({ title: i.title, poster: posters[n] }))
	};
	return pngResponse(await renderPng(story ? listStory(data) : listCard(data), story ? STORY : OG));
};
