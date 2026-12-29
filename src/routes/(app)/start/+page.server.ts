import { error, fail } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { dismissedKeys, popularOnVulu, trending } from '#lib/server/discover.ts';
import { dismissWork } from '#lib/server/suggestions.ts';
import { provider } from '#lib/server/db/schema.ts';
import { importResult } from '#lib/server/provider-import.ts';
import {
	interleave,
	dismissedMediaIds,
	libraryMediaIds,
	quickAdd,
	quickRate,
	type QuickCard
} from '#lib/server/quickstart.ts';
import { isMediaType, MEDIA_TYPES } from '#lib/labels.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

// Quick start (#130): popular works one at a time, to fill a new library in a minute. First the
// types the member follows (`?go=1&types=…`, none ticked: all of them), then cards of those only,
// without the works set aside with "Not for me".
export const load: PageServerLoad = async ({ locals, url }) => {
	const userId = requireUser(locals, url).id;
	if (!url.searchParams.has('go'))
		return { types: null, cards: [], more: Promise.resolve<QuickCard[]>([]) };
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
	// Streamed: provider trending comes from the worker (cached a day) and never blocks the page
	const more = getBoss()
		.then((boss) => Promise.all(types.map((type) => trending(db, boss, type).catch(() => []))))
		.then((lists) =>
			interleave(
				lists.map((list) =>
					list
						.filter((r) => !aside.has(`${r.provider}:${r.externalId}`))
						.map((r): QuickCard => ({
							key: r.mediaId ? `media:${r.mediaId}` : `${r.provider}:${r.externalId}`,
							mediaId: r.mediaId,
							provider: r.provider,
							externalId: r.externalId,
							type: r.type,
							title: r.title,
							posterUrl: r.posterUrl,
							year: r.year
						}))
				),
				known
			)
		)
		.catch((err) => {
			console.error('[start] provider trending unavailable', err);
			return [] as QuickCard[];
		});
	return { types, cards: interleave([local], known), more };
};

/** Score out of 100 from the form's half stars (1 to 10), or null. */
const halves = (form: FormData) => {
	const n = Number(form.get('halves'));
	return Number.isInteger(n) && n >= 1 && n <= 10 ? n * 10 : null;
};

export const actions: Actions = {
	mark: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const choice = form.get('choice');
		if (choice === 'skip') {
			// "Not for me" (#176): kept, so the work does not come back here nor in the suggestions
			const id = Number(form.get('mediaId'));
			const p = provider.enumValues.find((v) => v === form.get('provider'));
			const externalId = String(form.get('externalId') ?? '').slice(0, 64);
			const work = id > 0 ? { mediaId: id } : p && externalId ? { provider: p, externalId } : null;
			if (!work) return fail(400);
			await dismissWork(db, userId, work, true);
			return { added: false };
		}
		if (choice !== 'seen' && choice !== 'want' && choice !== 'current') return fail(400);
		const raw = Number(form.get('mediaId'));
		const mediaId = raw > 0 ? raw : await importResult(form, locals.locale);
		if (typeof mediaId !== 'number') return mediaId;
		const added = await quickAdd(db, userId, mediaId, choice, halves(form));
		return { mediaId, added };
	},
	rate: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const score = halves(form);
		if (score === null) return fail(400);
		if (!(await quickRate(db, userId, Number(form.get('mediaId')), score)))
			error(404, messages(locals.locale).errors.entryNotFound);
	}
};
