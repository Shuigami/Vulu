// The volumes of a book series (#137): Open Library lists each volume as its own book, numbered
// in its title ("Frieren - Tome 02"). The media page shows a strip of the ones in the catalogue.
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from './db';
import { media, mediaTitles } from './db/schema';
import { volumeOf } from '../relevance';

export type Volume = { mediaId: number; number: number; posterUrl: string | null };

/**
 * The catalogue's volumes of the series a numbered book belongs to, in order, one per number
 * (the one with a cover first, then the current work); empty when the book is not a numbered
 * volume or the only one known.
 */
export async function volumeSiblings(db: Db, work: { id: number; title: string; type: string }) {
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
	const byNumber = new Map<number, Volume>();
	for (const r of rows) {
		const v = volumeOf(r.title);
		if (!v || v.series !== own.series) continue;
		const kept = byNumber.get(v.number);
		const better =
			!kept || r.id === work.id || (kept.mediaId !== work.id && !kept.posterUrl && !!r.posterUrl);
		if (better) byNumber.set(v.number, { mediaId: r.id, number: v.number, posterUrl: r.posterUrl });
	}
	const volumes = [...byNumber.values()].sort((a, b) => a.number - b.number);
	return volumes.length > 1 ? volumes : [];
}
