import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { media, mediaExternalIds, users } from './db/schema';
import { dismissedKeys } from './discover';
import type { RelatedWork } from './related';
import { dismissWork, isDismissed, pickNext } from './suggestions';

const rel = (id: string, relation: RelatedWork['relation'], over: Partial<RelatedWork> = {}) =>
	({
		provider: 'tmdb',
		externalId: id,
		type: 'movie',
		title: id,
		originalTitle: null,
		year: null,
		posterUrl: null,
		isAdult: false,
		mediaId: null,
		relation,
		status: null,
		score: null,
		...over
	}) satisfies RelatedWork;

describe('continue the saga (#176)', () => {
	it('keeps sequels and later parts of the saga not in the library', () => {
		const next = pickNext(
			[
				rel('part1', 'collection', { releaseDate: '2021-09-15' }),
				rel('part3', 'collection', { releaseDate: '2026-12-16' }),
				rel('part4', 'collection'),
				rel('sequel', 'sequel'),
				rel('seen', 'sequel', { status: 'completed' }),
				rel('novel', 'source')
			],
			'2024-02-27'
		);
		expect(next.map((r) => r.externalId)).toEqual(['part3', 'part4', 'sequel']);
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('not for me (#176)', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };
	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('sets a provider result or a catalogue work aside, and back', async () => {
		const [user] = await db
			.insert(users)
			.values({ email: `dis-${run}@test.vulu`, username: `dis_${run}` })
			.returning({ id: users.id });
		created.users.push(user.id);
		const [m] = await db
			.insert(media)
			.values({ type: 'movie', title: `Film ${run}` })
			.returning({ id: media.id });
		created.media.push(m.id);
		await db
			.insert(mediaExternalIds)
			.values({ mediaId: m.id, provider: 'tmdb', externalId: `d${run}`, isPrimary: true });

		expect(
			await dismissWork(db, user.id, { provider: 'anilist', externalId: `a${run}` }, true)
		).toBe(true);
		expect(await dismissWork(db, user.id, { mediaId: m.id }, true)).toBe(true);
		expect(await dismissWork(db, user.id, { mediaId: m.id }, true)).toBe(true); // twice: once
		expect(await dismissedKeys(db, user.id)).toEqual(new Set([`anilist:a${run}`, `tmdb:d${run}`]));
		expect(await isDismissed(db, user.id, m.id)).toBe(true);

		await dismissWork(db, user.id, { mediaId: m.id }, false);
		expect(await isDismissed(db, user.id, m.id)).toBe(false);
		// A work without a provider id cannot be named
		expect(await dismissWork(db, user.id, { mediaId: -1 }, true)).toBe(false);
	});
});
