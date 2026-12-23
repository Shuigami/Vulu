// Test data, written with the app's own server code (library changes through updateEntry).
// Every name carries a unique suffix, so tests run in parallel on a reused database.
import { expect, test, type Page } from '@playwright/test';
import { createDb } from '../src/lib/server/db/index.ts';
import {
	episodes,
	media,
	mediaExternalIds,
	mediaTitles,
	seasons
} from '../src/lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { addToLibrary, updateEntry } from '../src/lib/server/library.ts';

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
		.values({ type, title, totalUnits, runtimeMinutes })
		.returning({ id: media.id });
	await db.insert(mediaTitles).values({ mediaId: row.id, title, locale: 'en' });
	return row.id;
}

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

/** Season 1 of a series, `count` episodes aired last month (titled "Episode N"); their ids. */
export async function seedEpisodes(mediaId: number, count: number) {
	const [season] = await db
		.insert(seasons)
		.values({ mediaId, number: 1, episodeCount: count })
		.returning({ id: seasons.id });
	const aired = new Date(Date.now() - 30 * 86_400_000);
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
