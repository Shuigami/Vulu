// Test data, written with the app's own server code (library changes through updateEntry).
// Every name carries a unique suffix, so tests run in parallel on a reused database.
import { expect, test, type Page } from '@playwright/test';
import { PgBoss } from 'pg-boss';
import { createDb } from '../src/lib/server/db/index.ts';
import {
	episodes,
	media,
	mediaExternalIds,
	mediaTitles,
	providerCache,
	seasons
} from '../src/lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { addToLibrary, updateEntry } from '../src/lib/server/library.ts';
import { menuEntry } from '../src/lib/server/work-menu.ts';
import { addToList, createList } from '../src/lib/server/lists.ts';

const db = createDb(process.env.DATABASE_URL!);

export const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export type User = { id: string; username: string; email: string; password: string };

/** Signs up through Better Auth's endpoint; the page's context keeps the session cookie. */
export async function signUp(page: Page): Promise<User> {
	const username = `e2e_${unique()}`;
	const user = { username, email: `${username}@example.com`, password: 'e2e-password-123' };
	const res = await page.request.post('/api/auth/sign-up/email', {
		data: { ...user, name: username },
		headers: {
			// Better Auth refuses cookie requests without a trusted Origin
			origin: test.info().project.use.baseURL!,
			// and allows 3 sign-ups per address every 10 s: each test signs up from its own
			'x-forwarded-for': `10.0.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`
		}
	});
	expect(res.ok(), await res.text()).toBe(true);
	return { ...user, id: (await res.json()).user.id };
}

/** A work in the catalogue, found by the local search. */
export async function seedMedia(
	type: 'movie' | 'tv' | 'book',
	title: string,
	totalUnits: number,
	runtimeMinutes?: number
) {
	const [row] = await db
		.insert(media)
		// The search leaves Japanese animation to AniList: it must know a movie is not
		.values({ type, title, totalUnits, runtimeMinutes, extra: { originalLanguage: 'en' } })
		.returning({ id: media.id });
	await db.insert(mediaTitles).values({ mediaId: row.id, title, locale: 'en' });
	return row.id;
}

export const seedPoster = (mediaId: number, posterUrl: string) =>
	db.update(media).set({ posterUrl }).where(eq(media.id, mediaId));

/** When the work came out (YYYY-MM-DD). */
export const seedRelease = (mediaId: number, startDate: string) =>
	db.update(media).set({ startDate }).where(eq(media.id, mediaId));

/** An edition of a book, by an ISBN of its own. */
export async function seedIsbn(mediaId: number) {
	const body = `979${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
	const sum = [...body].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0);
	const isbn = `${body}${(10 - (sum % 10)) % 10}`;
	await db
		.insert(mediaExternalIds)
		.values({ mediaId, provider: 'isbn13', externalId: isbn, isPrimary: true });
	return isbn;
}

/** A library entry being watched (logs "started", shown on the profile). */
export async function seedInProgress(userId: string, mediaId: number) {
	const entryId = await addToLibrary(db, userId, mediaId);
	await updateEntry(db, userId, entryId, { status: 'in_progress' });
	return entryId;
}

/** The poster colour the worker would have stored (#132). */
export async function seedColor(mediaId: number, color: string) {
	await db.update(media).set({ extra: { color } }).where(eq(media.id, mediaId));
}

/** A work in the library, planned. */
export const seedPlanned = (userId: string, mediaId: number) => addToLibrary(db, userId, mediaId);

/** Moves an entry's progress, through the usual rules. */
export async function seedProgress(userId: string, entryId: number, progress: number) {
	await updateEntry(db, userId, entryId, { progress });
}

/** Season 1 of a series, `count` episodes aired `daysAgo` (titled "Episode N"); their ids. */
export async function seedEpisodes(mediaId: number, count: number, daysAgo = 30) {
	const [season] = await db
		.insert(seasons)
		.values({ mediaId, number: 1, episodeCount: count })
		.returning({ id: seasons.id });
	const aired = new Date(Date.now() - daysAgo * 86_400_000);
	const rows = await db
		.insert(episodes)
		.values(
			Array.from({ length: count }, (_, i) => ({
				mediaId,
				seasonId: season.id,
				number: i + 1,
				absoluteNumber: i + 1,
				title: `Episode ${i + 1}`,
				airDate: aired
			}))
		)
		.returning({ id: episodes.id });
	return rows.map((r) => r.id);
}

/** An episode's picture. */
export const seedStill = (episodeId: number, stillUrl: string) =>
	db.update(episodes).set({ stillUrl }).where(eq(episodes.id, episodeId));

/** Someone's page as the worker stores it: `count` works not out yet. */
const person = (provider: 'tmdb' | 'openlibrary', title: string, count: number) => ({
	name: title,
	image: null,
	bio: null,
	birthday: null,
	works: Array.from({ length: count }, (_, i) => ({
		provider,
		externalId: `${title} ${i + 1}`,
		type: provider === 'tmdb' ? 'movie' : 'book',
		title: `${title} ${i + 1}`,
		originalTitle: null,
		year: 2099,
		releaseDate: '2099',
		posterUrl: null,
		isAdult: false,
		role: provider === 'tmdb' ? 'director' : 'author',
		character: null
	}))
});

/** Gives a work its provider id and its maker, whose id is `maker`. */
export async function seedMaker(mediaId: number, provider: 'tmdb' | 'openlibrary', maker: string) {
	await db
		.insert(mediaExternalIds)
		.values({ mediaId, provider, externalId: `e2e-${maker}`, isPrimary: true });
	const roles = [provider === 'tmdb' ? 'director' : 'author'];
	const crew = [{ id: maker, name: maker, image: null, roles }];
	await db
		.update(media)
		.set({ extra: { credits: { v: 2, crew, cast: [] } } })
		.where(eq(media.id, mediaId));
}

/** An author's page already in the provider cache. */
export const cacheAuthor = (id: string, title: string, count: number) =>
	db.insert(providerCache).values({
		key: `openlibrary:person:${id}`,
		value: person('openlibrary', title, count),
		expiresAt: new Date(Date.now() + 3600_000)
	});

/** Finished some day, the date unknown. */
export async function seedUndated(userId: string, mediaId: number) {
	const entryId = await addToLibrary(db, userId, mediaId);
	await updateEntry(db, userId, entryId, { status: 'completed', completedPrecision: 'unknown' });
}

/** The member's entry for a work, undefined when it is not in their library. */
export const entryOf = async (userId: string, mediaId: number) =>
	(await menuEntry(db, userId, mediaId)) ?? undefined;

/** The classics the quick start offers for movies: these catalogue works, on an English page. */
export async function cacheClassics(works: { id: number; title: string }[]) {
	const externalId = (id: number) => `e2e-classic-${id}`;
	await db.insert(mediaExternalIds).values(
		works.map((w) => ({
			mediaId: w.id,
			provider: 'tmdb' as const,
			externalId: externalId(w.id),
			isPrimary: true
		}))
	);
	const value = works.map((w) => ({
		provider: 'tmdb',
		externalId: externalId(w.id),
		type: 'movie',
		title: w.title,
		originalTitle: null,
		year: 2010,
		posterUrl: null,
		isAdult: false
	}));
	const expiresAt = new Date(Date.now() + 3600_000);
	await db
		.insert(providerCache)
		.values({ key: 'tmdb:en-US:classics:movie', value, expiresAt })
		.onConflictDoUpdate({ target: providerCache.key, set: { value, expiresAt } });
}

/** Stands in for the worker: jobs of the home page can be sent, none is answered by itself. */
export async function startQueues() {
	const boss = new PgBoss(process.env.DATABASE_URL!);
	await boss.start();
	await boss.createQueue('provider-person');
	return {
		/** Answers the page's job for the film maker `id`. */
		async answerMaker(id: string, title: string, count: number) {
			const [job] = await boss.findJobs('provider-person', { data: { id } });
			await boss.complete(
				'provider-person',
				job.id,
				{ person: person('tmdb', title, count) },
				{ includeQueued: true }
			);
		},
		stop: () => boss.stop({ graceful: false })
	};
}

/** A ranked list with these works, in order; its id. */
export async function seedRankedList(userId: string, mediaIds: number[]) {
	const input = { name: 'E2E Top', description: '', isPublic: false, isRanked: true };
	const id = await createList(db, userId, input);
	for (const mediaId of mediaIds) await addToList(db, userId, id, mediaId);
	return id;
}
