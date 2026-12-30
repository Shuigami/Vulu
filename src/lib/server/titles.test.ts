import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { media } from './db/schema';
import { localWork, requestLocale, synopsisNote, titleSql } from './titles';

describe('where a synopsis on a French page comes from', () => {
	const fr = { i18n: { fr: { overview: 'Une elfe…' } } };

	it('credits TMDB for an anime it translates', () => {
		expect(synopsisNote({ type: 'anime', extra: fr }, 'fr')).toBe('tmdb');
		expect(localWork({ title: 'Frieren', overview: 'An elf…', extra: fr }, 'fr').overview).toBe(
			'Une elfe…'
		);
	});

	it('says when only the English one exists', () => {
		expect(synopsisNote({ type: 'anime', extra: { i18n: { fr: {} } } }, 'fr')).toBe('english');
		expect(synopsisNote({ type: 'manga', extra: {} }, 'fr')).toBe('english');
	});

	it('says nothing elsewhere', () => {
		expect(synopsisNote({ type: 'anime', extra: fr }, 'en')).toBeNull();
		expect(synopsisNote({ type: 'movie', extra: {} }, 'fr')).toBeNull();
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('titles in the reader’s language (#180)', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const ids: number[] = [];
	afterAll(async () => {
		await db.delete(media).where(inArray(media.id, ids));
		await db.$client.end();
	});

	it('reads the English title on English pages, the stored one otherwise', async () => {
		const [dune, plain] = await db
			.insert(media)
			.values([
				{
					type: 'movie',
					title: 'Dune : Troisième partie',
					extra: { i18n: { en: { title: 'Dune: Part Three' } } }
				},
				{ type: 'movie', title: 'Amélie' }
			])
			.returning({ id: media.id });
		ids.push(dune.id, plain.id);
		const read = async () =>
			(
				await db
					.select({ id: media.id, title: titleSql() })
					.from(media)
					.where(inArray(media.id, ids))
					.orderBy(media.id)
			).map((r) => r.title);
		expect(await requestLocale.run('en', read)).toEqual(['Dune: Part Three', 'Amélie']);
		expect(await requestLocale.run('fr', read)).toEqual(['Dune : Troisième partie', 'Amélie']);
		// The worker: no request, the stored title
		expect(await read()).toEqual(['Dune : Troisième partie', 'Amélie']);
		const [row] = await db.select().from(media).where(eq(media.id, dune.id));
		expect(localWork({ ...row, overview: 'Résumé' }, 'en')).toEqual({
			title: 'Dune: Part Three',
			overview: 'Résumé'
		});
	});
});
