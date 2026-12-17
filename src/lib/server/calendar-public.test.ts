import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { popularUpcoming } from './calendar';
import { createDb } from './db';
import { episodes, libraryEntries, media, users } from './db/schema';

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('signed-out calendar (#182)', () => {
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

	it('shows episodes of works followed in public, most followed first, by air date', async () => {
		const people = await db
			.insert(users)
			.values(
				['a', 'b', 'hidden'].map((k) => ({
					email: `cal-${k}-${run}@test.vulu`,
					username: `cal_${k}_${run}`,
					...(k === 'hidden' && { profileVisibility: 'private' as const })
				}))
			)
			.returning({ id: users.id });
		created.users.push(...people.map((p) => p.id));
		const [a, b, hidden] = people;
		const works = await db
			.insert(media)
			.values(
				['Two', 'One', 'Private', 'Secret'].map((t) => ({
					type: 'tv' as const,
					title: `${t} ${run}`
				}))
			)
			.returning({ id: media.id });
		created.media.push(...works.map((w) => w.id));
		const [two, one, priv, secret] = works;
		// Far ahead, so other tests' data does not fill the window
		const day = (n: number) => new Date(Date.UTC(2099, 0, n, 20));
		await db.insert(episodes).values([
			{ mediaId: one.id, number: 1, airDate: day(2) },
			{ mediaId: two.id, number: 5, airDate: day(3) },
			{ mediaId: two.id, number: 4, airDate: day(1) },
			{ mediaId: priv.id, number: 1, airDate: day(1) },
			{ mediaId: secret.id, number: 1, airDate: day(1) }
		]);
		const entry = (userId: string, mediaId: number, extra = {}) => ({
			userId,
			mediaId,
			status: 'in_progress' as const,
			...extra
		});
		await db
			.insert(libraryEntries)
			.values([
				entry(a.id, two.id),
				entry(b.id, two.id),
				entry(a.id, one.id),
				entry(hidden.id, priv.id),
				entry(a.id, secret.id, { isPrivate: true })
			]);

		const rows = await popularUpcoming(db, day(0), day(10));
		expect(rows.map((r) => [r.mediaTitle, r.number, r.followers])).toEqual([
			[`Two ${run}`, 4, 2],
			[`One ${run}`, 1, 1],
			[`Two ${run}`, 5, 2]
		]);
		// Only the most followed work when the limit is 1
		expect(new Set((await popularUpcoming(db, day(0), day(10), 1)).map((r) => r.mediaId))).toEqual(
			new Set([two.id])
		);
	});
});
