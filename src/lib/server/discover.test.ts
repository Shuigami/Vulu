import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { media, users } from './db/schema';
import {
	notOutYet,
	pickComingSoon,
	popularOnVulu,
	rankRecommendations,
	releaseWhen
} from './discover';
import { addToLibrary, updateEntry } from './library';
import type { SearchResult } from './providers/types';

const r = (id: string, over: Partial<SearchResult> = {}): SearchResult => ({
	provider: 'tmdb',
	externalId: id,
	type: 'movie',
	title: `Film ${id}`,
	originalTitle: null,
	year: null,
	posterUrl: null,
	isAdult: false,
	...over
});

describe('rankRecommendations', () => {
	it('ranks works recommended by several seeds first, without owned or adult ones', () => {
		const ranked = rankRecommendations(
			[
				{ seed: 'A', results: [r('1'), r('2'), r('3'), r('x', { isAdult: true })] },
				{ seed: 'B', results: [r('4'), r('3'), r('owned')] }
			],
			new Set(['tmdb:owned'])
		);
		expect(ranked.map((x) => [x.externalId, x.because])).toEqual([
			['3', 'A'],
			['1', 'A'],
			['4', 'B'],
			['2', 'A']
		]);
	});
});

describe('coming soon (#166)', () => {
	const today = '2026-12-17';
	it('keeps works not out yet; undated ones only where asked', () => {
		expect(notOutYet(r('1', { releaseDate: '2026-12-17' }), today, false)).toBe(true);
		expect(notOutYet(r('1', { releaseDate: '2026-12-16' }), today, false)).toBe(false);
		expect(notOutYet(r('1', { releaseDate: '2026-12' }), today, false)).toBe(true);
		expect(notOutYet(r('1', { year: 2025 }), today, false)).toBe(false);
		expect(notOutYet(r('1', { year: 2027 }), today, false)).toBe(true);
		expect(notOutYet(r('1'), today, false)).toBe(false);
		expect(notOutYet(r('1'), today, true)).toBe(true);
	});

	it('merges the sources in order, each work once, adult ones out', () => {
		const picked = pickComingSoon(
			[
				{
					results: [r('1', { year: 2027 }), r('old', { year: 2020 })],
					dateless: true,
					sequelOf: 'S'
				},
				{
					results: [r('1', { year: 2027 }), r('2'), r('3', { year: 2028 })],
					dateless: false,
					by: 'P'
				},
				{ results: [r('4'), r('x', { isAdult: true })], dateless: true }
			],
			today
		);
		expect(picked.map((x) => [x.externalId, x.sequelOf ?? x.by ?? null])).toEqual([
			['1', 'S'],
			['3', 'P'],
			['4', null]
		]);
	});

	it('says when, as precisely as known', () => {
		expect(releaseWhen('2026-12-18', today, 'en')).toBe('Tomorrow');
		expect(releaseWhen('2026-12-29', today, 'en')).toBe('In 12 days');
		expect(releaseWhen('2027-03-12', today, 'en')).toBe('12 Mar 2027');
		expect(releaseWhen('2027-03', today, 'fr')).toBe('mars 2027');
		expect(releaseWhen('2027', today, 'en')).toBe('2027');
		expect(releaseWhen(null, today, 'fr')).toBe('Annoncé');
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('popularOnVulu', () => {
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

	it('counts distinct active members per work this week', async () => {
		const people = await db
			.insert(users)
			.values(
				['a', 'b', 'c'].map((n) => ({
					email: `pop_${run}_${n}@test.vulu`,
					username: `pop_${run}_${n}`
				}))
			)
			.returning({ id: users.id });
		const films = await db
			.insert(media)
			.values(['Hit', 'Niche'].map((t) => ({ type: 'movie' as const, title: `${t} ${run}` })))
			.returning({ id: media.id });
		created.users.push(...people.map((p) => p.id));
		created.media.push(...films.map((f) => f.id));
		const [hit, niche] = films.map((f) => f.id);

		for (const [p, m] of [
			[people[0], hit],
			[people[1], hit],
			[people[2], niche]
		] as const) {
			await updateEntry(db, p.id, await addToLibrary(db, p.id, m), { status: 'completed' });
		}
		const rows = (await popularOnVulu(db, people[0].id, 1000)).filter((x) =>
			created.media.includes(x.mediaId)
		);
		expect(rows.map((x) => [x.mediaId, x.members])).toEqual([
			[hit, 2],
			[niche, 1]
		]);
	});
});
