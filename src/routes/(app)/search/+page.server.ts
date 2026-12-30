import { error, redirect } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { db, getBoss } from '#lib/server/app.ts';
import { requireUser, viewerId } from '#lib/server/guard.ts';
import { libraryEntries, seasons } from '#lib/server/db/schema.ts';
import { addToLibrary } from '#lib/server/library.ts';
import { importResult } from '#lib/server/provider-import.ts';
import { remoteTypes, searchMedia, searchProviderType } from '#lib/server/search.ts';
import { setWorkStatus } from '#lib/server/work-menu.ts';
import { searchUsers } from '#lib/server/social.ts';
import { isMediaType, type EntryStatus } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const q = url.searchParams.get('q')?.trim().slice(0, 200) ?? '';
	const typeParam = url.searchParams.get('type');
	const type = isMediaType(typeParam) ? typeParam : undefined;
	if (!q) return { q, type, members: [], local: [], statuses: {}, remote: null };

	const [local, members] = await Promise.all([
		searchMedia(db, q, { type }),
		type ? [] : searchUsers(db, q)
	]);
	/** The viewer's status for the local results, by media id. */
	const statuses: Record<number, EntryStatus> = Object.fromEntries(
		local.length
			? (
					await db
						.select({ mediaId: libraryEntries.mediaId, status: libraryEntries.status })
						.from(libraryEntries)
						.where(
							and(
								eq(libraryEntries.userId, viewerId(locals)),
								inArray(
									libraryEntries.mediaId,
									local.map((m) => m.id)
								)
							)
						)
				).map((e) => [e.mediaId, e.status])
			: []
	);

	// Streamed: local results show at once, each provider's when the worker answers it. Books come
	// twice: from Open Library first (`quick`), then with what the slower BnF adds.
	const asked = remoteTypes(local.length, type).flatMap((t) =>
		(t === 'book' ? [true, false] : [false]).map((quick) => ({ t, quick }))
	);
	const remote = !asked.length
		? null
		: asked.map(({ t, quick }) =>
				getBoss()
					.then((boss) => searchProviderType(db, boss, q, t, { quick }))
					.catch((err) => {
						console.error('[search] provider search unavailable', err);
						return { type: t, results: [], failed: true };
					})
					.then((part) => ({ ...part, quick }))
			);

	return { q, type, members, local, statuses, remote };
};

const addAs = (form: FormData, userId: string, mediaId: number) =>
	form.get('status') === 'completed'
		? setWorkStatus(db, userId, mediaId, 'completed', 'guess')
		: addToLibrary(db, userId, mediaId);

export const actions: Actions = {
	// Both take `status`: planned, or completed ("seen", dated by what is most likely)
	/** Adds a media already in the catalogue (without JavaScript: the page adds through /entry). */
	add: async ({ request, locals, url }) => {
		const form = await request.formData();
		const mediaId = Number(form.get('mediaId'));
		if (!Number.isInteger(mediaId) || mediaId <= 0)
			error(400, messages(locals.locale).errors.invalidWork);
		await addAs(form, requireUser(locals, url).id, mediaId);
		redirect(303, `/media/${mediaId}`);
	},

	/** Imports a provider result into the catalogue through the worker, then adds it. */
	import: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const mediaId = await importResult(form, locals.locale);
		if (typeof mediaId !== 'number') return mediaId;
		await addAs(form, userId, mediaId);
		redirect(303, `/media/${mediaId}`);
	},

	/** Same import, without adding: opens the media page (home page suggestions). */
	open: async ({ request, locals }) => {
		const form = await request.formData();
		const mediaId = await importResult(form, locals.locale);
		if (typeof mediaId !== 'number') return mediaId;
		// An AniList season opens its franchise on that season
		const [season] =
			form.get('provider') === 'anilist'
				? await db
						.select({ id: seasons.id })
						.from(seasons)
						.where(
							and(
								eq(seasons.mediaId, mediaId),
								eq(seasons.anilistId, String(form.get('externalId')))
							)
						)
				: [];
		// A scanned copy: adding the book then picks that edition
		const isbn = form.get('provider') === 'isbn13' && String(form.get('externalId'));
		const query = season ? `?saison=${season.id}` : isbn ? `?isbn=${isbn}` : '';
		redirect(303, `/media/${mediaId}${query}`);
	}
};
