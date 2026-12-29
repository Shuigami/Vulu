import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fail, redirect } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { resolve } from '$app/paths';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { importJobs } from '#lib/server/db/schema.ts';
import { TRAKT_CLIENT_ID } from '$app/env/private';
import { parseGoodreads } from '#lib/server/imports/goodreads.ts';
import { parseLetterboxd, readLetterboxdFiles } from '#lib/server/imports/letterboxd.ts';
import { parseMal, readMalFile } from '#lib/server/imports/mal.ts';
import { parseTvTime, readTvTimeFiles } from '#lib/server/imports/tvtime.ts';
import { settleRow } from '#lib/server/imports/match.ts';
import { importResult } from '#lib/server/provider-import.ts';
import { ImportError, type Unmatched } from '#lib/server/imports/types.ts';
import { messages, type Messages } from '#lib/i18n/index.ts';
import { start, TRAKT_STATE_COOKIE, traktRedirectUri } from './start';
import type { Actions, PageServerLoad } from './$types';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;

/** A parser's error in the page's language. */
const unreadable = (err: unknown, m: Messages) =>
	fail(400, {
		error: err instanceof ImportError ? m.imports.errors[err.code] : m.imports.unreadable
	});

export const load: PageServerLoad = async ({ locals, url }) => {
	const jobs = await db
		.select()
		.from(importJobs)
		.where(eq(importJobs.userId, requireUser(locals, url).id))
		.orderBy(desc(importJobs.createdAt))
		.limit(10);
	return {
		traktEnabled: !!TRAKT_CLIENT_ID,
		// Outcome of the Trakt sign-in, set by the import/trakt callback
		traktResult: url.searchParams.get('trakt'),
		jobs: jobs.map((j) => ({
			id: j.id,
			source: j.source,
			status: j.status,
			error: j.error,
			createdAt: j.createdAt.toISOString(),
			stats: j.stats as {
				total?: number;
				imported?: number;
				kept?: number;
				unmatched?: number;
				anime?: { done: number; total: number }; // Trakt: matching anime on AniList first
			},
			unmatched: (j.unmatched as Unmatched[]).map(({ id, label, type, entry }) => ({
				// Rows stored without their entry can only be searched for
				id: entry && id ? id : null,
				label,
				type,
				status: entry?.status ?? null,
				score: entry?.score ?? null
			}))
		}))
	};
};

export const actions: Actions = {
	/** The member picked the work of an unmatched row: it takes the row's score, dates, progress. */
	match: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const known = Number(form.get('mediaId'));
		const mediaId = known > 0 ? known : await importResult(form, locals.locale);
		if (typeof mediaId !== 'number') return mediaId;
		const job = Number(form.get('job')) || 0;
		return { matched: await settleRow(db, userId, job, String(form.get('row')), mediaId) };
	},

	ignore: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		await settleRow(db, userId, Number(form.get('job')) || 0, String(form.get('row')), null);
	},

	anilist: async ({ request, locals, url }) => {
		const userName = String((await request.formData()).get('userName') ?? '').trim();
		if (!/^[A-Za-z0-9_-]{2,30}$/.test(userName)) {
			return fail(400, { error: messages(locals.locale).imports.badAnilist });
		}
		return start(requireUser(locals, url).id, 'anilist', { userName }, locals.locale);
	},

	goodreads: async ({ request, locals, url }) => {
		const m = messages(locals.locale);
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { error: m.imports.pickGoodreads });
		}
		if (file.size > MAX_FILE_BYTES) return fail(400, { error: m.imports.tooBig });
		let items;
		try {
			items = parseGoodreads(await file.text());
		} catch (err) {
			return unreadable(err, m);
		}
		if (!items.length) return fail(400, { error: m.imports.noBook });
		if (items.length > MAX_ROWS) return fail(400, { error: m.imports.tooManyRows(MAX_ROWS) });
		return start(requireUser(locals, url).id, 'goodreads', { items }, locals.locale);
	},

	letterboxd: async ({ request, locals, url }) => {
		const files = (await request.formData())
			.getAll('file')
			.filter((f): f is File => f instanceof File && f.size > 0);
		const m = messages(locals.locale);
		if (!files.length) return fail(400, { error: m.imports.pickLetterboxd });
		if (files.reduce((size, f) => size + f.size, 0) > MAX_FILE_BYTES)
			return fail(400, { error: m.imports.tooBig });
		let items;
		try {
			items = parseLetterboxd(await readLetterboxdFiles(files));
		} catch (err) {
			return unreadable(err, m);
		}
		if (!items.length) return fail(400, { error: m.imports.noFilm });
		if (items.length > MAX_ROWS) return fail(400, { error: m.imports.tooManyRows(MAX_ROWS) });
		return start(requireUser(locals, url).id, 'letterboxd', { items }, locals.locale);
	},

	tvtime: async ({ request, locals, url }) => {
		const files = (await request.formData())
			.getAll('file')
			.filter((f): f is File => f instanceof File && f.size > 0);
		const m = messages(locals.locale);
		if (!files.length) return fail(400, { error: m.imports.pickTvTime });
		if (files.reduce((size, f) => size + f.size, 0) > MAX_FILE_BYTES)
			return fail(400, { error: m.imports.tooBig });
		let items;
		try {
			items = parseTvTime(await readTvTimeFiles(files));
		} catch (err) {
			return unreadable(err, m);
		}
		if (!items.length) return fail(400, { error: m.imports.noWork });
		if (items.length > MAX_ROWS) return fail(400, { error: m.imports.tooManyRows(MAX_ROWS) });
		return start(requireUser(locals, url).id, 'tvtime', { items }, locals.locale);
	},

	mal: async ({ request, locals, url }) => {
		const m = messages(locals.locale);
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { error: m.imports.pickMal });
		}
		if (file.size > MAX_FILE_BYTES) return fail(400, { error: m.imports.tooBig });
		let items;
		try {
			items = parseMal(await readMalFile(file));
		} catch (err) {
			return unreadable(err, m);
		}
		if (!items.length) return fail(400, { error: m.imports.noWork });
		if (items.length > MAX_ROWS) return fail(400, { error: m.imports.tooManyRows(MAX_ROWS) });
		return start(requireUser(locals, url).id, 'mal', { items }, locals.locale);
	},

	trakt: async ({ request, locals, url }) => {
		const m = messages(locals.locale);
		if (!TRAKT_CLIENT_ID) return fail(503, { error: m.imports.traktOff });
		const userName = String((await request.formData()).get('userName') ?? '').trim();
		// Trakt slugs: letters, digits, dashes, underscores and dots
		if (!/^[A-Za-z0-9._-]{1,50}$/.test(userName)) {
			return fail(400, { error: m.imports.badTrakt });
		}
		return start(requireUser(locals, url).id, 'trakt', { userName }, locals.locale);
	},

	/** Private profiles: sign in on Trakt, which sends the user back to import/trakt with a code. */
	traktConnect: async ({ locals, url, cookies }) => {
		requireUser(locals, url);
		if (!TRAKT_CLIENT_ID) return fail(503, { error: messages(locals.locale).imports.traktOff });
		const state = randomUUID();
		// PKCE: Trakt gets the hash now, the worker proves it with the verifier when trading the code
		const verifier = randomBytes(32).toString('base64url');
		cookies.set(TRAKT_STATE_COOKIE, `${state}.${verifier}`, {
			path: resolve('import/trakt'),
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 600
		});
		const params = new URLSearchParams({
			response_type: 'code',
			client_id: TRAKT_CLIENT_ID,
			redirect_uri: traktRedirectUri(url),
			state,
			code_challenge: createHash('sha256').update(verifier).digest('base64url'),
			code_challenge_method: 'S256'
		});
		redirect(303, `https://trakt.tv/oauth/authorize?${params}`, { external: ['https://trakt.tv'] });
	}
};
