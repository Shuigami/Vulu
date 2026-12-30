import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { activityEvents, episodes, media, users } from './db/schema';
import { history, parseCursor, parseHistoryFilters } from './history';

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('viewing history (#175)', () => {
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

	const NOW = new Date('2026-12-17T20:00:00Z');
	const at = (iso: string) => new Date(iso);
	const all = parseHistoryFilters(new URLSearchParams(), NOW);

	it('lists every work by day, ranges merged per work, scores on completions, unknown dates last', async () => {
		const [user] = await db
			.insert(users)
			.values({ email: `hist-${run}@test.vulu`, username: `hist_${run}` })
			.returning({ id: users.id });
		created.users.push(user.id);
		const [show, film, other] = await db
			.insert(media)
			.values([
				{ type: 'tv', title: `Show ${run}` },
				{ type: 'movie', title: `Film ${run}` },
				{ type: 'tv', title: `Other ${run}` }
			])
			.returning({ id: media.id });
		created.media.push(show.id, film.id, other.id);
		await db
			.insert(episodes)
			.values(
				[1, 2, 3].map((n) => ({ mediaId: show.id, number: n, absoluteNumber: n, title: `Ep ${n}` }))
			);
		const ev = (
			mediaId: number,
			kind: 'episode' | 'completed' | 'rated',
			when: string,
			extra = {}
		) => ({
			userId: user.id,
			mediaId,
			kind,
			occurredAt: at(when),
			...extra
		});
		await db.insert(activityEvents).values([
			ev(show.id, 'episode', '2026-12-17T18:00:00Z', { amount: 1, progressAfter: 1 }),
			ev(show.id, 'episode', '2026-12-17T18:30:00Z', { amount: 1, progressAfter: 2 }),
			// Another work in between does not join its progress to the show's
			ev(other.id, 'episode', '2026-12-17T18:40:00Z', { amount: 1, progressAfter: 3 }),
			ev(show.id, 'episode', '2026-12-17T19:00:00Z', { amount: 1, progressAfter: 3 }),
			ev(film.id, 'completed', '2026-12-10T20:00:00Z'),
			ev(film.id, 'rated', '2026-12-10T20:05:00Z', { amount: 80 }),
			ev(film.id, 'completed', '2026-12-16T20:00:00Z'),
			ev(film.id, 'completed', '2026-11-01T12:00:00Z', {
				precision: 'unknown',
				source: 'import',
				dedupKey: `import:letterboxd:${film.id}:completed`
			}),
			// The quick start logs as an import too (feeds leave it out), but nothing was imported
			ev(other.id, 'completed', '2026-10-01T12:00:00Z', { precision: 'unknown', source: 'import' })
		]);

		const { rows, next } = await history(db, user.id, all, null, NOW);
		expect(next).toBeNull();
		expect(
			rows.map((r) => [r.title.split(' ')[0], r.kind, r.group, r.amount, r.viewing, r.score])
		).toEqual([
			['Show', 'episode', '2026-12-17', 1, null, null],
			['Other', 'episode', '2026-12-17', 1, null, null],
			['Show', 'episode', '2026-12-17', 2, null, null],
			['Film', 'completed', '2026-12-16', null, 3, null],
			['Film', 'completed', '2026-12-10', null, 2, 80],
			['Film', 'completed', null, null, 1, null],
			['Other', 'completed', null, null, 1, null]
		]);
		expect(rows[0].toEpisode).toMatchObject({ number: 3, title: 'Ep 3' });
		expect([rows[2].fromEpisode?.number, rows[2].toEpisode?.number]).toEqual([1, 2]);

		expect(rows.filter((r) => r.imported).map((r) => r.title.split(' ')[0])).toEqual(['Film']);

		// Filters: type, a day from the stats calendar, a title, imports left out
		const only = (q: string) =>
			history(db, user.id, parseHistoryFilters(new URLSearchParams(q), NOW), null, NOW).then((h) =>
				h.rows.map((r) => r.title.split(' ')[0])
			);
		expect(await only('type=movie&imports=0')).toEqual(['Film', 'Film']);
		expect(await only('type=tv&imports=0&q=other')).toEqual(['Other', 'Other']);
		expect(await only('jour=2026-12-10')).toEqual(['Film']);
		expect(await only(`q=other ${run}`)).toEqual(['Other', 'Other']);
		expect(await only('period=4w')).toEqual(['Show', 'Other', 'Show', 'Film', 'Film']);

		// Keyset pages: the cursor goes on from the last event read
		const first = await history(db, user.id, all, null, NOW);
		const cursor = parseCursor('0.2026-12-16T20:00:00.000Z.' + Number.MAX_SAFE_INTEGER);
		expect(first.rows.length).toBe(7);
		const after = await history(db, user.id, all, cursor, NOW);
		expect(after.rows.map((r) => r.group)).toEqual(['2026-12-16', '2026-12-10', null, null]);
		expect(parseCursor('nonsense')).toBeNull();
	});
});
