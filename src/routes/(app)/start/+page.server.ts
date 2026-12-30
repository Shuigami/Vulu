import { error, fail } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import {
	classics,
	dismissedKeys,
	popularOnVulu,
	trending,
	type DiscoverItem
} from '#lib/server/discover.ts';
import { dismissWork } from '#lib/server/suggestions.ts';
import { provider } from '#lib/server/db/schema.ts';
import { importResult } from '#lib/server/provider-import.ts';
import {
	interleave,
	dismissedMediaIds,
	libraryMediaIds,
	quickAdd,
	quickRate,
	quickUndo,
	type QuickCard
} from '#lib/server/quickstart.ts';
import { isMediaType, MEDIA_TYPES } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

// Quick start (#130): popular works one at a time, to fill a new library in a minute. First the
// types the member follows (`?go=1&types=…`, none ticked: all of them), then a grid of classics and
// cards of those only, without the works set aside with "Not for me".
export const load: PageServerLoad = async ({ locals, url }) => {
	const userId = requireUser(locals, url).id;
	if (!url.searchParams.has('go'))
		return { types: null, classics: [], cards: [], more: Promise.resolve<QuickCard[]>([]) };
	const asked = url.searchParams.getAll('types').filter(isMediaType);
	const types = asked.length ? asked : [...MEDIA_TYPES];
	const [mine, asideIds, aside, popular] = await Promise.all([
		libraryMediaIds(db, userId),
		dismissedMediaIds(db, userId),
		dismissedKeys(db, userId),
		popularOnVulu(db, userId, 40, types)
	]);
	const known = new Set([...mine, ...asideIds]);
	const local: QuickCard[] = popular.map((p) => ({
		key: `media:${p.mediaId}`,
		mediaId: p.mediaId,
		provider: null,
		externalId: null,
		type: p.type,
		title: p.title,
		posterUrl: p.posterUrl,
		year: null
	}));
	const fromProvider = (list: DiscoverItem[]) =>
		list
			// A later season is not where a library starts
			.filter((r) => !r.seasonOf && !aside.has(`${r.provider}:${r.externalId}`))
			.map((r): QuickCard => ({
				key: r.mediaId ? `media:${r.mediaId}` : `${r.provider}:${r.externalId}`,
				mediaId: r.mediaId,
				provider: r.provider,
				externalId: r.externalId,
				type: r.type,
				title: r.title,
				posterUrl: r.posterUrl,
				year: r.year
			}));
	// Streamed too, one list per type: a slow provider only delays its own
	const boss = getBoss();
	const ofType = types.map((type) => ({
		type,
		cards: boss
			.then((b) => classics(db, b, type))
			.then((list) => interleave([fromProvider(list)], known))
			.catch((err) => {
				console.error(`[start] ${type} classics unavailable`, err);
				return [] as QuickCard[];
			})
	}));
	// Streamed: provider trending comes from the worker (cached a day) and never blocks the page
	const more = boss
		.then((boss) => Promise.all(types.map((type) => trending(db, boss, type).catch(() => []))))
		.then((lists) => interleave(lists.map(fromProvider), known))
		.catch((err) => {
			console.error('[start] provider trending unavailable', err);
			return [] as QuickCard[];
		});
	return { types, classics: ofType, cards: interleave([local], known), more };
};

/** The work a card names: its catalogue id, else the provider's. */
const workOf = (form: FormData) => {
	const mediaId = Number(form.get('mediaId'));
	if (mediaId > 0) return { mediaId };
	const p = provider.enumValues.find((v) => v === form.get('provider'));
	const externalId = String(form.get('externalId') ?? '').slice(0, 64);
	return p && externalId ? { provider: p, externalId } : null;
};

/** Nobody waits for an import here, and several tapped in a row queue at the provider. */
const PATIENCE = 90_000;

export const actions: Actions = {
	mark: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const choice = form.get('choice');
		if (choice === 'skip') {
			// "Not for me" (#176): kept, so the work does not come back here nor in the suggestions
			const work = workOf(form);
			if (!work) return fail(400);
			await dismissWork(db, userId, work, true);
			return { added: false };
		}
		if (choice !== 'seen' && choice !== 'want' && choice !== 'current') return fail(400);
		const raw = Number(form.get('mediaId'));
		const mediaId = raw > 0 ? raw : await importResult(form, locals.locale, PATIENCE);
		if (typeof mediaId !== 'number') return mediaId;
		const added = await quickAdd(db, userId, mediaId, choice);
		return { mediaId, added };
	},
	/** Takes a choice back: "Not for me" lifted, or the work just added removed. */
	undo: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const work = workOf(form);
		if (!work) return fail(400);
		if (form.get('choice') === 'skip') await dismissWork(db, userId, work, false);
		// Not added after all (already in the library, or its import failed): nothing to remove
		else if (work.mediaId) await quickUndo(db, userId, work.mediaId);
	},
	rate: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		// 0 clears the rating
		const halves = Number(form.get('halves') ?? NaN);
		if (!Number.isInteger(halves) || halves < 0 || halves > 10) return fail(400);
		if (!(await quickRate(db, userId, Number(form.get('mediaId')), halves * 10 || null)))
			error(404, messages(locals.locale).errors.entryNotFound);
	}
};
