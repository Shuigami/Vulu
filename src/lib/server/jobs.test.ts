import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { discoverProvider, relatedProvider, type Providers } from './catalogue';
import { createDb } from './db';
import { media, mediaExternalIds, providerCache } from './db/schema';
import { discover } from './discover';
import { listKeys, purgeExpired, readCached } from './providers/cache';
import type { RelatedResult, SearchResult } from './providers/types';
import { relatedWorks } from './related';
import { requestLocale } from './titles';

// Integration test: needs a migrated database (pnpm db:up && pnpm db:migrate).
const db = createDb(process.env.DATABASE_URL!);
const DAY_MS = 24 * 3600 * 1000;
const externalId = `test-${randomUUID()}`;
const job = { type: 'movie' as const, externalId };
const french = listKeys.discover(job);
const english = listKeys.discover(job, 'en-US');
const search = `tmdb:search:movie:${externalId}`;
const result = (title: string) => [{ title }] as SearchResult[];

const store = (key: string, title: string, age: number) =>
	db
		.insert(providerCache)
		.values({ key, value: result(title), expiresAt: new Date(Date.now() - age) });
/** The worker's answer to a job is "fresh". */
const fakeBoss = () => {
	const send = vi.fn(async () => 'id');
	const findJobs = async () => [{ state: 'completed', output: { results: result('fresh') } }];
	return { send, boss: { send, findJobs } as unknown as PgBoss };
};
const clean = () =>
	db.delete(providerCache).where(inArray(providerCache.key, [french, english, search]));

beforeEach(clean);
afterAll(async () => {
	await clean();
	await db.$client.end();
});

it('reads a cached list without a job', async () => {
	await store(french, 'cached', -DAY_MS);
	const { boss, send } = fakeBoss();
	expect(await discover(db, boss, job)).toEqual(result('cached'));
	expect(send).not.toHaveBeenCalled();
});

it('serves an expired list and queues its refresh once', async () => {
	await store(french, 'old', DAY_MS);
	const { boss, send } = fakeBoss();
	expect(await discover(db, boss, job)).toEqual(result('old'));
	expect(send).toHaveBeenCalledExactlyOnceWith(
		'list-refresh',
		{ queue: 'provider-discover', data: job },
		expect.objectContaining({ singletonKey: french })
	);
});

it('waits for the worker when nothing is cached in the language of the page', async () => {
	await store(french, 'cached', -DAY_MS);
	const { boss, send } = fakeBoss();
	const list = await requestLocale.run('en', () => discover(db, boss, job));
	expect(list).toEqual(result('fresh'));
	expect(send).toHaveBeenCalledOnce();
});

it('finds what the worker stored, in either language', async () => {
	const client = { recommendations: async () => result('stored') };
	for (const [language, key] of [
		[undefined, french],
		['en-US', english]
	] as const) {
		const providers = { movie: { name: 'tmdb', client }, language } as unknown as Providers;
		await discoverProvider(db, providers, job);
		expect(await readCached(db, key)).toEqual({ value: result('stored'), stale: false });
	}
});

it('keeps expired lists a few days, not the other answers', async () => {
	await store(french, 'recent', DAY_MS);
	await store(english, 'too old', 7 * DAY_MS);
	await store(search, 'search', 1000);
	await purgeExpired(db);
	expect(await readCached(db, french)).not.toBeNull();
	expect(await readCached(db, english)).toBeNull();
	expect(await readCached(db, search)).toBeNull();
});

it('shows the other volumes of a book only the BnF has, from the list the worker stored', async () => {
	const key = listKeys.related('book', externalId, undefined, true);
	const [{ id }] = await db
		.insert(media)
		.values({
			type: 'book',
			title: 'Tome 1',
			extra: { series: { name: 'Saga', number: 1 }, authors: ['Autrice'] }
		})
		.returning({ id: media.id });
	try {
		await db
			.insert(mediaExternalIds)
			.values({ mediaId: id, provider: 'isbn13', externalId, isPrimary: true });
		const volume = {
			provider: 'isbn13',
			externalId: `${externalId}-2`,
			type: 'book',
			title: 'Tome 2',
			relation: 'saga',
			position: 2
		} as unknown as RelatedResult;
		const client = { volumes: async () => [volume] };
		const providers = { book: { name: 'openlibrary', client } } as unknown as Providers;
		const wikidata = { basedOn: async () => [] };
		await relatedProvider(db, providers, wikidata as never, id);
		const { boss, send } = fakeBoss();
		expect(await relatedWorks(db, boss, id, randomUUID())).toMatchObject([{ title: 'Tome 2' }]);
		expect(send).not.toHaveBeenCalled();
	} finally {
		await db.delete(media).where(eq(media.id, id));
		await db.delete(providerCache).where(eq(providerCache.key, key));
	}
});
