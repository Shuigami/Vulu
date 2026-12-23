// The volumes of a book series (#137): Open Library lists each volume as its own book, numbered
// in its title ("Frieren - Tome 02"). The media page shows a strip of the ones in the catalogue.
import { and, eq, sql } from 'drizzle-orm';
import { hasAuthor, seriesKey, surnameOf, type BookSeries } from '../book-titles';
import type { Db } from './db';
import { media, mediaTitles } from './db/schema';
import { volumeOf } from '../relevance';

export type Volume = { mediaId: number; number: number; posterUrl: string | null };

/**
 * The catalogue's volumes of the series a numbered book belongs to, in order, one per number
 * (the one with a cover first, then the current work); empty when the book is not a numbered
 * volume or the only one known.
 */
export async function volumeSiblings(
	db: Db,
	work: { id: number; title: string; type: string; extra?: Record<string, unknown> }
) {
	// Known by its series ("L'épée de la providence", Sorceleur 2): the same author's numbered
	// books of a series of that name
	const series = work.type === 'book' ? (work.extra?.series as BookSeries | null) : null;
	if (series) {
		const authors = (work.extra?.authors as string[] | undefined) ?? [];
		const rows = await db
			.select({
				id: media.id,
				series: sql<BookSeries>`${media.extra} -> 'series'`,
				authors: sql<string[] | null>`${media.extra} -> 'authors'`,
				posterUrl: media.posterUrl
			})
			.from(media)
			.where(and(eq(media.type, 'book'), sql`${media.extra} -> 'series' ->> 'number' is not null`));
		const key = seriesKey(series.name);
		return inOrder(
			rows
				.filter(
					(r) =>
						seriesKey(r.series.name) === key &&
						(r.id === work.id || authors.some((a) => hasAuthor(r.authors ?? [], surnameOf(a))))
				)
				.map((r) => ({ id: r.id, number: r.series.number, posterUrl: r.posterUrl })),
			work.id
		);
	}
	const own = work.type === 'book' ? volumeOf(work.title) : null;
	if (!own) return [];
	// Prefix match on any title, through the trigram index; volumeOf then keeps the series only
	const escaped = own.series.replace(/[\\%_]/g, '\\$&');
	const pattern = `${escaped.split(' ').join('%')}%`;
	const rows = await db
		.selectDistinct({ id: media.id, title: mediaTitles.title, posterUrl: media.posterUrl })
		.from(mediaTitles)
		.innerJoin(media, eq(media.id, mediaTitles.mediaId))
		.where(
			and(
				eq(media.type, 'book'),
				sql`f_unaccent(lower(${mediaTitles.title})) like f_unaccent(lower(${pattern}))`
			)
		)
		.limit(500);
	return inOrder(
		rows.flatMap((r) => {
			const v = volumeOf(r.title);
			return v?.series === own.series
				? [{ id: r.id, number: v.number, posterUrl: r.posterUrl }]
				: [];
		}),
		work.id
	);
}

/** One volume per number: the work itself, else the one with a cover; empty when alone. */
function inOrder(rows: { id: number; number: number; posterUrl: string | null }[], own: number) {
	const byNumber = new Map<number, Volume>();
	for (const r of rows) {
		const kept = byNumber.get(r.number);
		const better =
			!kept || r.id === own || (kept.mediaId !== own && !kept.posterUrl && !!r.posterUrl);
		if (better) byNumber.set(r.number, { mediaId: r.id, number: r.number, posterUrl: r.posterUrl });
	}
	const volumes = [...byNumber.values()].sort((a, b) => a.number - b.number);
	return volumes.length > 1 ? volumes : [];
}
