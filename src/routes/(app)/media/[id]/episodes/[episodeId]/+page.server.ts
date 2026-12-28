import { titleSql } from '#lib/server/titles.ts';
import { error, fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db, getBoss } from '#lib/server/app.ts';
import { QUEUES } from '#lib/server/jobs.ts';
import { requireUser, viewerId as viewerOf } from '#lib/server/guard.ts';
import { libraryEntries, media } from '#lib/server/db/schema.ts';
import { episodePage, episodeToRate, markEpisode, rateEpisode } from '#lib/server/episodes.ts';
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
		.select({ id: media.id, title: titleSql(), type: media.type, posterUrl: media.posterUrl })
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
	// Its full credits (#160): the regulars in it are only in the episode's own TMDB credits
	if (m.type === 'tv' && !episode.credits?.full)
		getBoss()
			.then((boss) =>
				boss.send(
					QUEUES.episodeCredits,
					{ episodeId: episode.id },
					{ singletonKey: `episode-credits:${episode.id}` }
				)
			)
			.catch((err) => console.error('[episode] credits not queued', err));
	// Episodes synced before synopses and stills were stored: fetch them again once
	if (episode.stale)
		getBoss()
			.then((boss) =>
				boss.send(QUEUES.syncEpisodes, { mediaId }, { singletonKey: `episodes:${mediaId}` })
			)
			.catch((err) => console.error('[episode] episode sync not queued', err));
	return { media: m, episode, inLibrary: !!entry };
};

export const actions: Actions = {
	episode: async ({ params, request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const seen = form.get('seen') === 'true';
		const { locale } = locals;
		const mediaId = parseId(params.id, locale);
		const episodeId = parseId(params.episodeId, locale);
		if (!(await markEpisode(db, userId, mediaId, episodeId, seen, form.has('before'))))
			error(404, messages(locale).errors.episodeNotFound);
		// Seen: to rate (#123), unless rated already
		return {
			episode: seen ? await episodeToRate(db, userId, mediaId, { id: episodeId }, locale) : null
		};
	},

	// The score travels in the user's scale; empty clears it. The rating sheet (#123) sends half
	// stars instead (`halves`, 1 to 10).
	rate: async ({ params, request, locals, url }) => {
		const user = requireUser(locals, url);
		const scale = user.ratingScale ?? 5;
		const form = await request.formData();
		const { locale } = locals;
		let score: number | null;
		if (form.has('halves')) {
			const halves = Number(form.get('halves'));
			if (!Number.isInteger(halves) || halves < 1 || halves > 10)
				return fail(400, { error: messages(locale).media.scoreRange(scale) });
			score = halves * 10;
		} else {
			const raw = String(form.get('score') ?? '').replace(',', '.');
			const value = Number(raw);
			if (raw !== '' && !(value >= 0 && value <= scale))
				return fail(400, { error: messages(locale).media.scoreRange(scale) });
			score = raw === '' ? null : fromScale(value, scale);
		}
		const ok = await rateEpisode(
			db,
			user.id,
			parseId(params.id, locale),
			parseId(params.episodeId, locale),
			score
		);
		if (!ok) error(404, messages(locale).errors.episodeNotFound);
	}
};
