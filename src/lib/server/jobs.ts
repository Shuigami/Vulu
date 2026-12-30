// pg-boss queues shared by the app (senders) and the worker (handlers).
import type { Locale } from '../i18n';
import type { PgBoss } from 'pg-boss';
import type { Db } from './db';
import type { MalItem } from './imports/mal';
import { requestLocale } from './titles';
import type { JellyfinEvent } from './jellyfin';
import type { ImportItem } from './imports/types';
import { readCached } from './providers/cache';
import type {
	BookEdition,
	MediaType,
	Person,
	PersonProvider,
	Provider,
	RelatedResult,
	SearchResult,
	WatchProviders
} from './providers/types';

export const QUEUES = {
	search: 'provider-search',
	importMedia: 'media-import',
	syncEpisodes: 'media-episodes',
	refreshAiring: 'airing-refresh',
	libraryImport: 'library-import',
	jellyfin: 'jellyfin-event',
	purgeCache: 'cache-purge',
	discover: 'provider-discover',
	animeFranchises: 'anime-franchises',
	releaseNotifications: 'release-notifications',
	releasesOut: 'releases-out',
	pushTest: 'push-test',
	classics: 'classics',
	mediaColor: 'media-color',
	mediaCredits: 'media-credits',
	person: 'provider-person',
	episodeCredits: 'episode-credits',
	mediaRatings: 'media-ratings',
	imdbRatings: 'imdb-ratings',
	related: 'provider-related',
	editions: 'provider-editions',
	watch: 'provider-watch',
	refreshList: 'list-refresh'
} as const;

/** `quick`: books from Open Library alone, the BnF's come with the full answer. */
export type SearchJob = { type: MediaType; query: string; quick?: boolean };
export type SearchOutput = { results: SearchResult[] };
/**
 * Trending works of `type`, or recommendations for the work `externalId`; `upcoming`: works not
 * out yet, `classics`: the works most people have seen (quick start), `sequels`: works that follow `externalId` (#166).
 */
export type DiscoverJob = {
	type: MediaType;
	externalId?: string;
	kind?: 'upcoming' | 'sequels' | 'classics';
};
/** `refresh` bypasses the provider cache (daily refresh). */
export type ImportJob = {
	type: MediaType;
	provider: Provider;
	externalId: string;
	refresh?: boolean;
};
export type EpisodesJob = { mediaId: number };
/** Someone's page (#159). */
export type PersonJob = { provider: PersonProvider; id: string };
export type PersonOutput = { person: Person | null };
/** The editions of a book (#168), when its edition picker opens. */
export type EditionsJob = { mediaId: number };
export type EditionsOutput = { editions: BookEdition[] | null };
/** An episode's full credits, on its page's first visit (#160). */
export type EpisodeCreditsJob = { episodeId: number };
/** A work's poster colour (#132); without `mediaId`, a batch of works that have none yet. */
export type ColorJob = { mediaId?: number };
/** Where to watch a catalogue work (#183). */
export type WatchJob = { mediaId: number };
export type WatchOutput = { providers: WatchProviders | null };
/** Works related to a catalogue work (#173). */
export type RelatedJob = { mediaId: number };
export type RelatedOutput = { results: RelatedResult[] };
/** An expired list to fetch again, already served to the page: the job that asks for it. */
export type RefreshListJob =
	| { queue: typeof QUEUES.discover; data: DiscoverJob & { locale?: Locale } }
	| { queue: typeof QUEUES.person; data: PersonJob & { locale?: Locale } }
	| { queue: typeof QUEUES.related; data: RelatedJob & { locale?: Locale } };
/** One work's ratings from the other sites (#172); without `mediaId`, a batch past the id `after`. */
export type RatingsJob = { mediaId?: number; after?: number };
/** Imports the next classic of the quick start the catalogue does not have, from this rank on. */
export type ClassicsJob = { at: number };
/** Re-imports a batch of works stored without credits (#156), past the id `after`. */
export type CreditsJob = { after: number };
/** One anime work to turn into its franchise; without `mediaId`, queues every one left. */
export type FranchiseJob = { mediaId?: number };
/** A user's library import; AniList lists are fetched by the worker, CSV rows come parsed. */
export type LibraryImportJob = { importId: number; userId: string } & (
	| { source: 'anilist'; userName: string }
	| { source: 'trakt'; userName: string }
	// Private profile: the OAuth code and PKCE verifier, traded for a token by the worker (never stored)
	| { source: 'trakt'; code: string; redirectUri: string; codeVerifier: string }
	| { source: 'goodreads' | 'letterboxd' | 'tvtime'; items: ImportItem[] }
	| { source: 'mal'; items: MalItem[] }
);
export type JellyfinJob = { integrationId: number; userId: string; event: JellyfinEvent };
/** A test notification to every device of the user (button in /settings). */
/** `locale`: the language of the test notification (the page's). */
export type PushTestJob = { userId: string; locale: Locale };
export type ImportOutput = { mediaId: number | null };

/**
 * Sends a job and waits for the worker's result: lets the app use provider APIs
 * while only the worker calls them. Throws if the job fails or takes too long.
 * When `signal` aborts (the browser gave up), the job is cancelled so it stops holding a worker slot.
 * On a timeout, a job still queued is cancelled too: nobody waits for it any more, and left there
 * it would delay every later request (a running one goes on, its result is cached for a retry).
 */
export async function requestJob<O extends object>(
	boss: PgBoss,
	name: string,
	data: object,
	timeoutMs = 8000,
	signal?: AbortSignal
): Promise<O> {
	// The page's language goes along (#180): the worker answers lists in it
	const locale = requestLocale.getStore();
	const id = await boss.send(name, locale ? { ...data, locale } : data, {
		retryLimit: 0,
		expireInSeconds: Math.ceil(timeoutMs / 1000)
	});
	if (!id) throw new Error(`Job ${name} was not created`);

	const deadline = Date.now() + timeoutMs;
	let queued = true;
	for (let delay = 20; Date.now() < deadline; delay = Math.min(delay * 2, 100)) {
		await new Promise((r) => setTimeout(r, delay));
		if (signal?.aborted) {
			await boss.cancel(name, id).catch(() => {});
			throw new Error(`Job ${name} cancelled: request aborted`);
		}
		const [job] = await boss.findJobs<object>(name, { id });
		queued = job?.state === 'created';
		if (job?.state === 'completed') return job.output as O;
		if (job?.state === 'failed' || job?.state === 'cancelled') {
			const message = (job.output as { message?: string } | null)?.message ?? job.state;
			throw new Error(`Job ${name} ${job.state}: ${message}`);
		}
	}
	if (queued) await boss.cancel(name, id).catch(() => {});
	throw new Error(`Job ${name} timed out after ${timeoutMs} ms`);
}

/**
 * A provider list the worker keeps in `provider_cache` under `key`: read here at once, without a
 * job. An expired one is served too while the worker refreshes it; only a missing one is waited for.
 */
export async function requestCached<T>(
	db: Db,
	boss: PgBoss,
	{ queue, data }: RefreshListJob,
	key: string,
	request: () => Promise<T>
): Promise<T> {
	const hit = await readCached<T>(db, key);
	if (!hit) return request();
	if (hit.stale) {
		const locale = requestLocale.getStore();
		// Its own queue, so refreshes never hold the slots of jobs someone waits for; one per key
		// every five minutes, however many pages ask
		boss
			.send(
				QUEUES.refreshList,
				{ queue, data: { ...data, ...(locale && { locale }) } },
				{ retryLimit: 0, singletonKey: key, singletonSeconds: 300 }
			)
			.catch((err) => console.error(`[cache] refresh of ${key} not queued`, err));
	}
	return hit.value;
}
