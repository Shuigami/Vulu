import { randomUUID } from 'node:crypto';
import { Resvg } from '@resvg/resvg-js';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { imageColor, pickColor, thumbnailUrl, updateColor } from './color';
import { createDb } from './db';
import { media } from './db/schema';

/** A PNG: a red poster on a wide grey border. */
const poster = () =>
	new Resvg(
		'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="40" height="60" fill="#808080"/><rect x="10" y="15" width="20" height="30" fill="#e01010"/></svg>'
	)
		.render()
		.asPng();

describe('poster colour', () => {
	it('asks the CDN for its smallest size', () => {
		expect(thumbnailUrl('https://image.tmdb.org/t/p/w342/abc.jpg')).toBe(
			'https://image.tmdb.org/t/p/w92/abc.jpg'
		);
		expect(
			thumbnailUrl('https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1-x.jpg')
		).toBe('https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx1-x.jpg');
		expect(thumbnailUrl('https://covers.openlibrary.org/b/id/123-L.jpg?default=false')).toBe(
			'https://covers.openlibrary.org/b/id/123-S.jpg?default=false'
		);
		expect(thumbnailUrl('https://covers.openlibrary.org/b/id/123-L.jpg')).toBe(
			'https://covers.openlibrary.org/b/id/123-S.jpg'
		);
	});

	it('lets the vivid colour win over greys, and ignores transparency', () => {
		const color = imageColor(poster(), 'image/png')!;
		const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
		expect(r).toBeGreaterThan(180);
		expect(Math.max(g, b)).toBeLessThan(70);
		expect(pickColor(new Uint8Array([10, 20, 30, 0]))).toBeNull();
		expect(imageColor(new Uint8Array([1, 2, 3]), 'image/jpeg')).toBeNull();
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('colour of a work in the database (#132)', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const created: number[] = [];

	afterAll(async () => {
		await db.delete(media).where(inArray(media.id, created));
		await db.$client.end();
	});

	it('stores the colour once per poster, keeping the other extras', async () => {
		const posterUrl = `https://image.tmdb.org/t/p/w342/${randomUUID()}.png`;
		const [m] = await db
			.insert(media)
			.values({ type: 'movie', title: 'Colour', posterUrl, extra: { tmdbId: '1' } })
			.returning({ id: media.id });
		created.push(m.id);
		const asked: string[] = [];
		const fake = (async (u: string) => {
			asked.push(u);
			return new Response(new Uint8Array(poster()), { headers: { 'content-type': 'image/png' } });
		}) as typeof fetch;
		await updateColor(db, m.id, fake);
		await updateColor(db, m.id, fake);
		expect(asked).toEqual([posterUrl.replace('w342', 'w92')]);
		const [row] = await db.select({ extra: media.extra }).from(media).where(eq(media.id, m.id));
		expect(row.extra).toMatchObject({ tmdbId: '1', colorOf: posterUrl });
		expect(row.extra.color).toMatch(/^#[0-9a-f]{6}$/);
	});
});
