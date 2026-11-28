import { error, fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db, getBoss } from '#lib/server/app.ts';
import { QUEUES } from '#lib/server/jobs.ts';
import { requireUser, viewerId as viewerOf } from '#lib/server/guard.ts';
import { libraryEntries, media } from '#lib/server/db/schema.ts';
import { episodePage, markEpisode, rateEpisode } from '#lib/server/episodes.ts';
import { messages, type Locale } from '#lib/i18n/index.ts';
import { fromScale } from '#lib/labels.ts';
import type { Actions, PageServerLoad } from './$types';

const parseId = (raw: string, locale: Locale) => {
	const id = Number(raw);
	if (!Number.isInteger(id) || id <= 0) error(404, messages(locale).errors.episodeNotFound);
	return id;
};

export const load: PageServerLoad = async ({ params, locals }) => {
	const t = messages(locals.locale);
	const mediaId = parseId(params.id, locals.locale);
	const viewerId = viewerOf(locals);
	const [m] = await db
		.select({ id: media.id, title: media.title, type: media.type, posterUrl: media.posterUrl })
		.from(media)
		.where(eq(media.id, mediaId));
	if (!m) error(404, t.errors.workNotFound);
	const [entry] = await db
		.select({ progress: libraryEntries.progress, startedOn: libraryEntries.startedOn })
		.from(libraryEntries)
		.where(and(eq(libraryEntries.mediaId, mediaId), eq(libraryEntries.userId, viewerId)));
	const episode = await episodePage(
		db,
		mediaId,
		parseId(params.episodeId, locals.locale),
		viewerId,
		entry ?? null,
		locals.locale
	);
	if (!episode) error(404, t.errors.episodeNotFound);
	// Episodes synced before synopses and stills were stored: fetch them again once
	if (episode.stale)
		getBoss()
			.then((boss) =>
				boss.send(QUEUES.syncEpisodes, { mediaId }, { singletonKey: `episodes:${mediaId}` })
			)
			.catch((err) => console.error('[episode] episode sync not queued', err));
	return { media: m, episode };
};

export const actions: Actions = {
	episode: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const seen = (await request.formData()).get('seen') === 'true';
		const { locale } = locals;
		const ok = await markEpisode(
			db,
			userId,
			parseId(params.id, locale),
			parseId(params.episodeId, locale),
			seen
		);
		if (!ok) error(404, messages(locale).errors.episodeNotFound);
	},

	// The score travels in the user's scale; empty clears it
	rate: async ({ params, request, locals, url }) => {
		const user = requireUser(locals, url);
		const scale = user.ratingScale ?? 5;
		const raw = String((await request.formData()).get('score') ?? '').replace(',', '.');
		const value = Number(raw);
		const { locale } = locals;
		if (raw !== '' && !(value >= 0 && value <= scale))
			return fail(400, { error: messages(locale).media.scoreRange(scale) });
		const ok = await rateEpisode(
			db,
			user.id,
			parseId(params.id, locale),
			parseId(params.episodeId, locale),
			raw === '' ? null : fromScale(value, scale)
		);
		if (!ok) error(404, messages(locale).errors.episodeNotFound);
	}
};
