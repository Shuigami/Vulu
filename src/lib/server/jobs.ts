// pg-boss queues shared by the app (senders) and the worker (handlers).
import type { Locale } from '../i18n';
import type { PgBoss } from 'pg-boss';
import type { MalItem } from './imports/mal';
import { requestLocale } from './titles';
import type { JellyfinEvent } from './jellyfin';
import type { ImportItem } from './imports/types';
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
	pushTest: 'push-test',
	mediaColor: 'media-color',
	mediaCredits: 'media-credits',
	person: 'provider-person',
	episodeCredits: 'episode-credits',
	mediaRatings: 'media-ratings',
	imdbRatings: 'imdb-ratings',
	related: 'provider-related',
	editions: 'provider-editions',
	watch: 'provider-watch'
} as const;

/** `quick`: books from Open Library alone, the BnF's come with the full answer. */
export type SearchJob = { type: MediaType; query: string; quick?: boolean };
export type SearchOutput = { results: SearchResult[] };
/**
 * Trending works of `type`, or recommendations for the work `externalId`; `upcoming`: works not
 * out yet, `sequels`: works that follow `externalId` (#166).
 */
export type DiscoverJob = {
	type: MediaType;
	externalId?: string;
	kind?: 'upcoming' | 'sequels';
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
/** One work's ratings from the other sites (#172); without `mediaId`, a batch past the id `after`. */
export type RatingsJob = { mediaId?: number; after?: number };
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
	| { source: 'goodreads' | 'letterboxd'; items: ImportItem[] }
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
	for (let delay = 20; Date.now() < deadline; delay = Math.min(delay * 2, 100)) {
		await new Promise((r) => setTimeout(r, delay));
		if (signal?.aborted) {
			await boss.cancel(name, id).catch(() => {});
			throw new Error(`Job ${name} cancelled: request aborted`);
		}
		const [job] = await boss.findJobs<object>(name, { id });
		if (job?.state === 'completed') return job.output as O;
		if (job?.state === 'failed' || job?.state === 'cancelled') {
			const message = (job.output as { message?: string } | null)?.message ?? job.state;
			throw new Error(`Job ${name} ${job.state}: ${message}`);
		}
	}
	throw new Error(`Job ${name} timed out after ${timeoutMs} ms`);
}
