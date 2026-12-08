import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { media, mediaTitles } from './db/schema';
import { volumeSiblings } from './volumes';

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('volumes of a book series (#137)', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set: run pnpm db:up && pnpm db:migrate');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const ids: number[] = [];

	afterAll(async () => {
		await db.delete(media).where(inArray(media.id, ids));
		await db.$client.end();
	});

	async function book(title: string, posterUrl: string | null = null) {
		const [{ id }] = await db
			.insert(media)
			.values({ type: 'book', title, posterUrl })
			.returning({ id: media.id });
		await db.insert(mediaTitles).values({ mediaId: id, title });
		ids.push(id);
		return { id, title, type: 'book' };
	}

	it('lists the catalogue volumes of the series, one per number, in order', async () => {
		const series = `Serie ${run}`;
		const v2 = await book(`${series} - Tome 02`);
		const v1 = await book(`${series} Tome 1`);
		const v1cover = await book(`${series} vol. 1`, 'c.jpg');
		const v10 = await book(`${series} 10`);
		await book(`${series} Origins 3`); // another series
		await book(`${series}`); // not numbered

		expect(await volumeSiblings(db, v2)).toEqual([
			{ mediaId: v1cover.id, number: 1, posterUrl: 'c.jpg' },
			{ mediaId: v2.id, number: 2, posterUrl: null },
			{ mediaId: v10.id, number: 10, posterUrl: null }
		]);
		// The current work wins its number, even without a cover
		expect((await volumeSiblings(db, v1))[0].mediaId).toBe(v1.id);
	});

	it('gives nothing for unnumbered books, lone volumes and other types', async () => {
		const lone = await book(`Lone ${run} 4`);
		expect(await volumeSiblings(db, lone)).toEqual([]);
		expect(await volumeSiblings(db, { id: 0, title: `Plain ${run}`, type: 'book' })).toEqual([]);
		expect(await volumeSiblings(db, { id: 0, title: `Serie ${run} 2`, type: 'manga' })).toEqual([]);
	});
});
