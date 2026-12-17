import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { media, mediaTitles } from './db/schema';
import { arrangeResults, searchMedia } from './search';

// Integration test: needs a migrated database (pnpm db:up && pnpm db:migrate).
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const db = createDb(url);

afterAll(() => db.$client.end());

class Rollback extends Error {}

/** Runs `fn` in a transaction that is always rolled back, leaving the database untouched. */
async function inRollback(
	fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<void>
) {
	await db
		.transaction(async (tx) => {
			await fn(tx);
			throw new Rollback();
		})
		.catch((err) => {
			if (!(err instanceof Rollback)) throw err;
		});
}

describe('searchMedia', () => {
	it('finds titles regardless of accents and case', async () => {
		await inRollback(async (tx) => {
			const [frieren] = await tx
				.insert(media)
				.values({ type: 'anime', title: 'Frieren' })
				.returning({ id: media.id });
			await tx.insert(mediaTitles).values([
				{ mediaId: frieren.id, title: 'Sōsō no Furīren', locale: 'ja-Latn' },
				{ mediaId: frieren.id, title: 'Frieren', locale: 'fr' }
			]);
			const [dune] = await tx
				.insert(media)
				.values({ type: 'book', title: 'Dune' })
				.returning({ id: media.id });
			await tx.insert(mediaTitles).values({ mediaId: dune.id, title: 'Dune', locale: 'en' });

			const results = await searchMedia(tx, 'soso no furiren');
			// The database may already hold seed data, so only check the rows inserted here.
			const ids = results.map((r) => r.id);
			expect(ids).toContain(frieren.id);
			expect(ids).not.toContain(dune.id);
			expect(results.find((r) => r.id === frieren.id)?.score).toBe(1);
		});
	});

	it('leaves out Japanese animation imported from TMDB, not other animation', async () => {
		await inRollback(async (tx) => {
			const film = (originalLanguage: string) =>
				tx
					.insert(media)
					.values({
						type: 'movie',
						title: 'Zorblax Totoro',
						extra: { genres: ['Animation', 'Famille'], originalLanguage }
					})
					.returning({ id: media.id });
			const [[ja], [en]] = await Promise.all([film('ja'), film('en')]);
			await tx.insert(mediaTitles).values([
				{ mediaId: ja.id, title: 'Zorblax Totoro', locale: 'fr' },
				{ mediaId: en.id, title: 'Zorblax Totoro', locale: 'fr' }
			]);
			const ids = (await searchMedia(tx, 'zorblax totoro')).map((r) => r.id);
			expect(ids).toContain(en.id);
			expect(ids).not.toContain(ja.id);
		});
	});
});

describe('arrangeResults (#179)', () => {
	const r = (id: string, title: string, more = {}) => ({
		provider: 'anilist' as const,
		externalId: id,
		type: 'anime' as const,
		title,
		originalTitle: null,
		year: null,
		posterUrl: null,
		isAdult: false,
		...more
	});
	it('shows a franchise once, main works first, other scripts last', () => {
		const out = arrangeResults(
			[
				r('10', '葬送のフリーレン'),
				r('4', 'Mini', { sideOf: '1' }),
				r('1', 'Frieren'),
				r('2', 'Frieren Season 2', { seasonOf: '1' }),
				r('3', 'Frieren 3rd Season', { seasonOf: '2' }),
				// Its first season is in the catalogue, shown by the local search
				r('6', 'Other Season 2', { seasonOf: '5' }),
				// Its first season is nowhere: kept
				r('8', 'Lone Season 2', { seasonOf: '7' })
			],
			'frieren',
			new Set(['anilist:5'])
		);
		expect(out.map((x) => x.externalId)).toEqual(['1', '8', '4', '10']);
		// A query in Japanese keeps the provider's order
		expect(
			arrangeResults([r('10', '葬送のフリーレン'), r('1', 'Frieren')], '葬送', new Set()).map(
				(x) => x.externalId
			)
		).toEqual(['10', '1']);
	});
});
