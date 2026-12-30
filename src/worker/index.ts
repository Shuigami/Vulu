// Worker entry point: runs pg-boss jobs with the same code as the SvelteKit app.
// Only the worker calls the TMDB, AniList and Open Library APIs.
import { PgBoss } from 'pg-boss';
import {
	withoutEpisodes,
	createProviders,
	discoverProvider,
	hasEpisodes,
	importMedia,
	gatheredJustNow,
	isBookToGather,
	mediaWithoutCredits,
	personProvider,
	refreshList,
	relatedProvider,
	watchProvider,
	editionsProvider,
	searchProvider,
	staleAiringMedia,
	syncEpisodeCredits,
	syncEpisodes
} from '../lib/server/catalogue';
import { createDb } from '../lib/server/db';
import { mediaWithoutColor, updateColor } from '../lib/server/color';
import {
	createRatingSources,
	importImdbRatings,
	mediaWithoutMoreRatings,
	updateRatings
} from '../lib/server/ratings';
import {
	QUEUES,
	type DiscoverJob,
	type ColorJob,
	type ClassicsJob,
	type CreditsJob,
	type EpisodeCreditsJob,
	type EpisodesJob,
	type FranchiseJob,
	type JellyfinJob,
	type LibraryImportJob,
	type ImportJob,
	type ImportOutput,
	type PersonJob,
	type EditionsJob,
	type EditionsOutput,
	type PersonOutput,
	type PushTestJob,
	type RatingsJob,
	type RefreshListJob,
	type RelatedJob,
	type RelatedOutput,
	type WatchJob,
	type WatchOutput,
	type SearchJob,
	type SearchOutput
} from '../lib/server/jobs';
import { and, eq } from 'drizzle-orm';
import { importJobs, mediaExternalIds } from '../lib/server/db/schema';
import { MEDIA_TYPES } from '../lib/labels';
import { knownIds } from '../lib/server/discover';
import { nextClassic } from '../lib/server/quickstart';
import { animeToGroup, mergeSeasons } from '../lib/server/franchises';
import { resolveMal } from '../lib/server/imports/mal';
import { resolveTraktAnime } from '../lib/server/imports/trakt';
import { runImport } from '../lib/server/imports/run';
import type { ImportItem } from '../lib/server/imports/types';
import { purgeExpired } from '../lib/server/providers/cache';
import { createTraktClient } from '../lib/server/providers/trakt';
import { createWikidataClient } from '../lib/server/providers/wikidata';
import { messages } from '../lib/i18n';
import { createMailer } from '../lib/server/mail';
import { pushToUser, sendReleaseNotifications, sendReleasesOut } from '../lib/server/notifications';
import { createPushSender } from '../lib/server/webpush';
import { eventLabel, recordEvent, scrobble } from '../lib/server/scrobble';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (!process.env.TMDB_API_KEY)
	console.warn('[worker] TMDB_API_KEY is not set: movie/TV jobs will fail');

const db = createDb(url);
const providers = createProviders(process.env);
// Lists shown to English pages (#180): TMDB in English; imports always use `providers` (French)
const english = createProviders(process.env, 'en-US', providers.anilist);
const shownIn = (job: { data: object }) =>
	(job.data as { locale?: string }).locale === 'en' ? english : providers;
// Ratings from IMDb, Trakt, MyAnimeList and Google Books (#172); sources without a key are skipped
const ratingSources = createRatingSources(process.env);
const wikidata = createWikidataClient();
const trakt = process.env.TRAKT_CLIENT_ID
	? createTraktClient({ clientId: process.env.TRAKT_CLIENT_ID })
	: null;
// Release notifications: e-mail (console without SMTP_URL) and web push when VAPID keys are set
const sendMail = createMailer(process.env.SMTP_URL, process.env.MAIL_FROM);
const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
const sendPush =
	VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY
		? createPushSender({
				publicKey: VAPID_PUBLIC_KEY,
				privateKey: VAPID_PRIVATE_KEY,
				subject: VAPID_SUBJECT || 'mailto:noreply@localhost'
			})
		: null;
if (!sendPush) console.warn('[worker] VAPID keys are not set: no push notifications');
// Public URL for the links in e-mails (ORIGIN in production, BETTER_AUTH_URL in development)
const origin = (
	process.env.ORIGIN ??
	process.env.BETTER_AUTH_URL ??
	'http://localhost:5173'
).replace(/\/$/, '');

// LISTEN/NOTIFY (one connection) wakes workers as soon as the app sends a job the user waits on
const boss = new PgBoss({ connectionString: url, useListenNotify: true });
boss.on('error', (err) => console.error('[worker] pg-boss error', err));

await boss.start();
for (const name of Object.values(QUEUES)) await boss.createQueue(name);
// Without notify a job waits up to the 2 s polling interval before a worker picks it up
for (const name of [
	QUEUES.search,
	QUEUES.discover,
	QUEUES.importMedia,
	QUEUES.person,
	QUEUES.editions,
	QUEUES.related,
	QUEUES.watch
])
	await boss.updateQueue(name, { notify: true });

// A search on "all types" sends one job per type: run them side by side, the per-provider
// rate limiters still keep each API within its quota.
await boss.work<SearchJob, SearchOutput>(
	QUEUES.search,
	{ localConcurrency: 15 },
	async ([job]) => ({
		results: await searchProvider(db, shownIn(job), job.data.type, job.data.query, {
			quick: job.data.quick
		})
	})
);

// One home page asks for many (#166, #176): most are cache hits or wait on a provider's rate
// limiter, so enough run side by side that a slow AniList request never holds up the rest
await boss.work<DiscoverJob, SearchOutput>(
	QUEUES.discover,
	{ localConcurrency: 25 },
	async ([job]) => ({
		results: await discoverProvider(db, shownIn(job), job.data)
	})
);

// A media page's related works (#173), streamed to it
await boss.work<RelatedJob, RelatedOutput>(
	QUEUES.related,
	{ localConcurrency: 10 },
	async ([job]) => ({
		results: await relatedProvider(db, shownIn(job), wikidata, job.data.mediaId)
	})
);

// Where to watch (#183), fetched by the media page once shown
await boss.work<WatchJob, WatchOutput>(QUEUES.watch, { localConcurrency: 3 }, async ([job]) => ({
	providers: await watchProvider(db, providers, job.data.mediaId)
}));

// Someone's page (#159): the visitor waits for it
await boss.work<PersonJob, PersonOutput>(
	QUEUES.person,
	{ localConcurrency: 10 },
	async ([job]) => ({
		person: await personProvider(db, shownIn(job), job.data.provider, job.data.id)
	})
);

// Expired lists the app already served from the cache. Two at a time: they share the providers' rate
// limiters with the jobs a visitor waits for, so few may stand before those
await boss.work<RefreshListJob>(QUEUES.refreshList, { localConcurrency: 2 }, async ([job]) =>
	refreshList(db, shownIn(job.data), wikidata, job.data)
);

// A book's editions (#168): the reader waits for the picker
await boss.work<EditionsJob, EditionsOutput>(QUEUES.editions, async ([job]) => ({
	editions: await editionsProvider(db, providers, job.data.mediaId)
}));

// An episode's full credits (#160), queued by its page's first visit
await boss.work<EpisodeCreditsJob>(QUEUES.episodeCredits, async ([job]) => {
	const stored = await syncEpisodeCredits(db, providers, job.data.episodeId);
	console.log(`[worker] credits of episode ${job.data.episodeId} -> ${stored ? 'stored' : 'none'}`);
});

await boss.work<ImportJob, ImportOutput>(
	QUEUES.importMedia,
	// Gathering a book takes half a minute: room left for the imports someone waits for
	{ localConcurrency: 5 },
	async ([job]) => {
		const { type, provider, externalId, refresh } = job.data;
		// The id must be the type's source's (a TMDB id typed anime would be asked to AniList)
		// — a book may also be named by its ISBN
		if (providers[type].name !== provider && !(type === 'book' && provider === 'isbn13'))
			return { mediaId: null };
		const recent =
			type === 'book' && refresh ? await gatheredJustNow(db, provider, externalId) : null;
		if (recent) return { mediaId: recent };
		const mediaId = await importMedia(db, providers, type, externalId, {
			refresh,
			quick: type === 'book' && !refresh
		});
		console.log(`[worker] import ${type} ${externalId} -> media ${mediaId}`);
		// A book opened from what one record says: its other records, languages and chapters now
		if (type === 'book' && !refresh && mediaId && (await isBookToGather(db, mediaId)))
			await boss.send(
				QUEUES.importMedia,
				{ type, provider, externalId, refresh: true },
				{ singletonKey: `credits:${mediaId}` }
			);
		// Episodes come in a separate job so adding a show stays fast for the user
		if (mediaId && hasEpisodes(type)) await boss.send(QUEUES.syncEpisodes, { mediaId });
		// The poster's colour too (#132), after the answer the user waits for
		if (mediaId) await boss.send(QUEUES.mediaColor, { mediaId });
		// And what other sites think of it (#172), refreshed with every re-import
		if (mediaId) await boss.send(QUEUES.mediaRatings, { mediaId });
		return { mediaId };
	}
);

await boss.work<EpisodesJob>(QUEUES.syncEpisodes, { localConcurrency: 2 }, async ([job]) => {
	const count = await syncEpisodes(db, providers, job.data.mediaId);
	console.log(`[worker] episodes media ${job.data.mediaId} -> ${count}`);
	// Works of the franchise's seasons imported before it (or by a list import) join it now
	const merged = await mergeSeasons(db, job.data.mediaId);
	if (merged) console.log(`[worker] franchise ${job.data.mediaId} merged ${merged} works`);
});

// Anime stored as one work per AniList season (before franchises, docs/franchises-anime.md):
// re-imported as their franchise, episodes synced, then the season works merged into it.
// One at a time: each costs a request per season against AniList's 30 a minute.
await boss.work<FranchiseJob>(QUEUES.animeFranchises, async ([job]) => {
	const { mediaId } = job.data;
	if (!mediaId) {
		const ids = await animeToGroup(db);
		for (const id of ids)
			await boss.send(QUEUES.animeFranchises, { mediaId: id }, { singletonKey: `franchise:${id}` });
		return void console.log(`[worker] franchises queued for ${ids.length} anime`);
	}
	const [primary] = await db
		.select({ externalId: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.where(and(eq(mediaExternalIds.mediaId, mediaId), eq(mediaExternalIds.isPrimary, true)));
	if (!primary) return; // already merged into its franchise by an earlier job
	const franchiseId = await importMedia(db, providers, 'anime', primary.externalId, {
		refresh: true
	});
	if (!franchiseId) return;
	await syncEpisodes(db, providers, franchiseId);
	// A prequel that became a work of its own: the series kept `mediaId`
	if (franchiseId !== mediaId) await syncEpisodes(db, providers, mediaId);
	const merged = await mergeSeasons(db, franchiseId);
	console.log(`[worker] franchise of media ${mediaId} -> ${franchiseId}, merged ${merged}`);
});
// shortcut: queued at every start; once done only anime that cannot form a franchise (side
// branches, works AniList dropped, seasons out of order) are tried again. Stop it if those become many.
await boss.send(QUEUES.animeFranchises, {}, { singletonKey: 'franchises:all' });

// Ambient colour of a work from its poster (#132): one small thumbnail per work. Without a
// mediaId, a batch of works without one (backfill at start and daily, library imports included),
// queued again while batches come back full.
await boss.work<ColorJob>(QUEUES.mediaColor, async ([job]) => {
	// A scheduled run has no data
	const mediaId = job.data?.mediaId;
	if (mediaId) return void (await updateColor(db, mediaId));
	const ids = await mediaWithoutColor(db, 100);
	for (const id of ids) await updateColor(db, id);
	console.log(`[worker] poster colours: ${ids.length} works`);
	if (ids.length === 100) await boss.send(QUEUES.mediaColor, {});
});
await boss.send(QUEUES.mediaColor, {}, { singletonKey: 'colors:all' });
await boss.schedule(QUEUES.mediaColor, '30 4 * * *'); // daily, 04:30 UTC

// Cast, crew and authors (#156) of works stored before them: re-imported 20 at a time, one every
// 5 s, so the providers' rate limits (AniList: 30 a minute) stay free for searches. Episodes and
// colour are left alone.
await boss.work<CreditsJob>(QUEUES.mediaCredits, async ([job]) => {
	const rows = await mediaWithoutCredits(db, job.data.after, 20);
	for (const r of rows) {
		// e.g. a TMDB work typed anime
		if (providers[r.type].name !== r.provider && r.provider !== 'isbn13') continue;
		try {
			await importMedia(db, providers, r.type, r.externalId, { refresh: true });
		} catch (err) {
			console.warn(`[worker] credits of media ${r.id} failed`, err);
		}
		await new Promise((done) => setTimeout(done, 5000));
	}
	console.log(`[worker] credits: ${rows.length} works after ${job.data.after}`);
	if (rows.length === 20) await boss.send(QUEUES.mediaCredits, { after: rows.at(-1)!.id });
});
// shortcut: walked again at every start; works no provider knows any more are re-tried each time
await boss.send(QUEUES.mediaCredits, { after: 0 }, { singletonKey: 'credits:all' });

// The quick start's classics, imported ahead of the members who will tap them: one every 15 s, so
// the providers stay free for people (some 250 works the first time, then a few now and then)
await boss.work<ClassicsJob>(QUEUES.classics, async ([job]) => {
	const lists = await Promise.all(
		MEDIA_TYPES.map((type) =>
			discoverProvider(db, providers, { type, kind: 'classics' }).catch((err) => {
				console.warn(`[worker] ${type} classics unavailable`, err);
				return [];
			})
		)
	);
	const next = nextClassic(lists, await knownIds(db, lists.flat()), job.data?.at ?? 0);
	if (!next) return;
	const { type, provider, externalId } = next.work;
	await boss.send(QUEUES.importMedia, { type, provider, externalId });
	// One chain at a time, also after a restart
	await boss.send(
		QUEUES.classics,
		{ at: next.at + 1 },
		{ startAfter: 15, singletonKey: 'classics', singletonSeconds: 10 }
	);
});
await boss.send(QUEUES.classics, { at: 0 }, { singletonKey: 'classics', singletonSeconds: 10 });
await boss.schedule(QUEUES.classics, '30 5 * * *'); // daily, 05:30 UTC

// Other sites' ratings (#172): one work after its import; without one, works never asked, 20 at
// a time, one every 3 s (Google Books allows 1000 requests a day without a key).
await boss.work<RatingsJob>(QUEUES.mediaRatings, { localConcurrency: 2 }, async ([job]) => {
	const { mediaId, after = 0 } = job.data ?? {};
	if (mediaId) return void (await updateRatings(db, ratingSources, mediaId));
	const ids = await mediaWithoutMoreRatings(db, after, 20);
	for (const id of ids) {
		await updateRatings(db, ratingSources, id).catch((err) =>
			console.warn(`[worker] ratings of media ${id} failed`, err)
		);
		await new Promise((done) => setTimeout(done, 3000));
	}
	console.log(`[worker] ratings: ${ids.length} works after ${after}`);
	if (ids.length === 20) await boss.send(QUEUES.mediaRatings, { after: ids.at(-1)! });
});
await boss.send(QUEUES.mediaRatings, { after: 0 }, { singletonKey: 'ratings:all' });

// IMDb ratings (#172): IMDb's daily dataset, read once a day (and at start, at most daily)
await boss.work(QUEUES.imdbRatings, async () => {
	console.log(`[worker] IMDb ratings: ${await importImdbRatings(db)} works`);
});
await boss.schedule(QUEUES.imdbRatings, '0 5 * * *'); // daily, 05:00 UTC
await boss.send(
	QUEUES.imdbRatings,
	{},
	{ singletonKey: 'imdb:start', singletonSeconds: 20 * 3600 }
);

// Daily: re-import airing media that users follow (status, totals), which re-syncs episodes.
await boss.work(QUEUES.refreshAiring, async () => {
	const stale = await staleAiringMedia(db);
	for (const m of stale) {
		const job: ImportJob = {
			type: m.type,
			provider: m.provider,
			externalId: m.externalId,
			refresh: true
		};
		await boss.send(QUEUES.importMedia, job);
	}
	console.log(`[worker] refresh queued for ${stale.length} airing media`);
});
await boss.schedule(QUEUES.refreshAiring, '0 3 * * *'); // daily, 03:00 UTC

// Library imports: AniList lists are fetched here (the app never calls providers).
await boss.work<LibraryImportJob>(QUEUES.libraryImport, async ([job]) => {
	const { importId, userId } = job.data;
	const fail = (error: string) =>
		db
			.update(importJobs)
			.set({ status: 'failed', error, finishedAt: new Date() })
			.where(eq(importJobs.id, importId));
	// Fetching and matching can take minutes before runImport starts: running already
	await db.update(importJobs).set({ status: 'running' }).where(eq(importJobs.id, importId));

	let items: ImportItem[];
	if (job.data.source === 'anilist') {
		const { userName } = job.data;
		const lists = await Promise.all([
			providers.anilist!.userList(userName, 'anime'),
			providers.anilist!.userList(userName, 'manga')
		]);
		if (lists.every((l) => l === null)) return void (await fail('anilist_user_not_found'));
		items = lists.flatMap((l) => l ?? []);
	} else if (job.data.source === 'trakt') {
		if (!trakt) return void (await fail('trakt_not_configured'));
		let library;
		if ('code' in job.data) {
			const { code, redirectUri, codeVerifier } = job.data;
			const token = await trakt.exchangeCode(code, redirectUri, codeVerifier);
			if (!token) return void (await fail('trakt_auth_failed'));
			try {
				library = await trakt.userLibrary('me', token);
			} finally {
				await trakt.revoke(token).catch((err) => console.error('[worker] trakt revoke', err));
			}
		} else library = await trakt.userLibrary(job.data.userName);
		if (!library) return void (await fail('trakt_user_not_found'));
		items = await resolveTraktAnime(db, providers.anilist!, library, (done, total) =>
			db
				.update(importJobs)
				.set({ stats: { anime: { done, total } } })
				.where(eq(importJobs.id, importId))
		);
	} else if (job.data.source === 'mal') {
		items = await resolveMal(providers.anilist!, job.data.items);
	} else {
		items = job.data.items;
	}
	const stats = await runImport(db, providers, {
		importId,
		userId,
		source: job.data.source,
		items
	});
	console.log(`[worker] library import ${importId} (${job.data.source})`, stats);
	// Imported shows need their episodes now: the calendar, and the time spent watching them
	for (const mediaId of await withoutEpisodes(db, userId)) {
		await boss.send(QUEUES.syncEpisodes, { mediaId });
	}
});

// Jellyfin "watched" events, queued by /hooks/jellyfin/[token]
await boss.work<JellyfinJob>(QUEUES.jellyfin, async ([job]) => {
	const { integrationId, userId, event } = job.data;
	const result = await scrobble(db, providers, userId, event);
	await recordEvent(db, integrationId, {
		at: new Date().toISOString(),
		label: eventLabel(event),
		result
	});
	console.log(`[worker] jellyfin ${eventLabel(event)} -> ${result}`);
});

await boss.work(QUEUES.purgeCache, async () => {
	console.log(`[worker] purged ${await purgeExpired(db)} expired cache entries`);
});
await boss.schedule(QUEUES.purgeCache, '0 4 * * *'); // daily, 04:00 UTC

// Morning digest of today's episodes, after the 03:00 UTC airing refresh
await boss.work(QUEUES.releaseNotifications, async () => {
	const stats = await sendReleaseNotifications(db, { sendMail, sendPush, origin });
	console.log('[worker] release notifications', stats);
});
await boss.schedule(QUEUES.releaseNotifications, '0 8 * * *', null, { tz: 'Europe/Paris' });

// Episodes whose time is known, as they come out, for members who asked for it
await boss.work(QUEUES.releasesOut, async () => {
	const pushes = await sendReleasesOut(db, { sendPush });
	if (pushes) console.log(`[worker] ${pushes} pushes for episodes just out`);
});
await boss.schedule(QUEUES.releasesOut, '*/5 * * * *');

await boss.work<PushTestJob>(QUEUES.pushTest, async ([job]) => {
	if (!sendPush) return;
	const sent = await pushToUser(
		db,
		job.data.userId,
		{
			title: 'Vulu',
			body: messages(job.data.locale ?? 'en').notify.testBody,
			url: 'settings/notifications',
			tag: 'test'
		},
		sendPush
	);
	console.log(`[worker] test push for ${job.data.userId} -> ${sent} devices`);
});

console.log('[worker] started');

async function shutdown(signal: string) {
	console.log(`[worker] ${signal} received, stopping`);
	await boss.stop({ graceful: true });
	await db.$client.end();
	process.exit(0);
}
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
