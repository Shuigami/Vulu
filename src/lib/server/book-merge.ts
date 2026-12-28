// Works of the catalogue that turn out to be one book (books.ts) become one: library entries,
// journal, lists and titles move to the work kept, and the old address leads there. Worker only.
import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { entryTotal } from '../labels';
import type { Db } from './db';
import {
	activityEvents,
	entryCovers,
	libraryEntries,
	listItems,
	media,
	mediaExternalIds,
	mediaRedirects,
	mediaTitles
} from './db/schema';
import type { ProviderMedia } from './providers/types';

type Entry = typeof libraryEntries.$inferSelect;

const RANK: Record<Entry['status'], number> = {
	completed: 4,
	in_progress: 3,
	paused: 2,
	dropped: 1,
	planned: 0
};

/**
 * A reader's two entries for one book as one: the furthest reading stands (its unit, edition and
 * progress go together), completed with what only the other has. Pure, for the tests.
 */
export function mergeBookEntries(a: Entry, b: Entry): Entry {
	const ahead = (x: Entry, y: Entry) =>
		RANK[x.status] - RANK[y.status] ||
		x.progress - y.progress ||
		x.updatedAt.getTime() - y.updatedAt.getTime();
	const [keep, other] = ahead(a, b) >= 0 ? [a, b] : [b, a];
	const both = (x: string | null, y: string | null) =>
		x && y && x !== y ? `${x}\n\n${y}` : (x ?? y);
	const first = [a.startedOn, b.startedOn].filter((d) => d !== null).sort()[0] ?? null;
	return {
		...keep,
		score: keep.score ?? other.score,
		startedOn: first,
		repeatCount: Math.max(a.repeatCount, b.repeatCount),
		review: keep.review ?? other.review,
		reviewSpoiler: keep.review ? keep.reviewSpoiler : other.reviewSpoiler,
		// A second review is not lost: it goes to the private notes
		notes: both(
			both(keep.notes, other.notes),
			keep.review && other.review !== keep.review ? other.review : null
		),
		edition: keep.edition ?? (keep.progress ? null : other.edition),
		toc: keep.toc ?? other.toc,
		isFavorite: a.isFavorite || b.isFavorite,
		isPrivate: a.isPrivate || b.isPrivate
	};
}

/**
 * Merges into `mediaId` the books whose primary id is one of `ids`. Idempotent; returns the
 * number of works merged.
 */
export async function mergeBooks(
	db: Db,
	mediaId: number,
	ids: ProviderMedia['externalIds']
): Promise<number> {
	if (!ids.length) return 0;
	const same = or(
		...ids.map((i) =>
			and(eq(mediaExternalIds.provider, i.provider), eq(mediaExternalIds.externalId, i.externalId))
		)
	);
	const duplicates = await db
		.select({ id: media.id })
		.from(mediaExternalIds)
		.innerJoin(media, and(eq(media.id, mediaExternalIds.mediaId), eq(media.type, 'book')))
		.where(and(same, eq(mediaExternalIds.isPrimary, true), ne(media.id, mediaId)))
		.orderBy(media.id);
	let merged = 0;
	for (const { id } of duplicates) if (await mergeBook(db, id, mediaId)) merged++;
	return merged;
}

function mergeBook(db: Db, from: number, into: number) {
	return db.transaction(async (tx) => {
		// Both works stay put meanwhile: no entry is added to the one that goes
		const works = await tx
			.select({ id: media.id, totalUnits: media.totalUnits })
			.from(media)
			.where(inArray(media.id, [from, into]))
			.orderBy(media.id)
			.for('update');
		const old = works.find((w) => w.id === from);
		const target = works.find((w) => w.id === into);
		if (!old || !target) return false;

		const entries = await tx
			.select()
			.from(libraryEntries)
			.where(inArray(libraryEntries.mediaId, [from, into]))
			.for('update');
		// Counted against the page count they had: the kept work's is another edition's
		const own = (e: Entry): Entry =>
			e.mediaId === from && e.bookUnit !== 'chapters' && e.progress > 0
				? { ...e, totalUnitsOverride: entryTotal(e, old.totalUnits) }
				: e;
		// Written directly, not through updateEntry: a merge is nothing the reader did
		for (const list of Map.groupBy(entries, (e) => e.userId).values()) {
			const moving = list.find((e) => e.mediaId === from);
			if (!moving) continue;
			const staying = list.find((e) => e.mediaId === into);
			const entry = staying ? mergeBookEntries(own(moving), staying) : own(moving);
			const gone = list.find((e) => e.id !== entry.id);
			if (gone) {
				await tx.execute(sql`insert into review_likes (user_id, entry_id, created_at)
					select user_id, ${entry.id}, created_at from review_likes
					where entry_id = ${gone.id} and ${entry.review === gone.review}
					on conflict do nothing`);
				// The photo of their copy, when only the entry that goes has one
				if (gone.coverUrl && !entry.coverUrl) {
					await tx
						.update(entryCovers)
						.set({ entryId: entry.id })
						.where(eq(entryCovers.entryId, gone.id));
					entry.coverUrl = gone.coverUrl.replace(/\d+(?=\?|$)/, String(entry.id));
				}
				await tx.delete(libraryEntries).where(eq(libraryEntries.id, gone.id));
			}
			const { id, ...values } = entry;
			await tx
				.update(libraryEntries)
				.set({ ...values, mediaId: into })
				.where(eq(libraryEntries.id, id));
		}

		await tx.update(activityEvents).set({ mediaId: into }).where(eq(activityEvents.mediaId, from));
		await tx.execute(sql`insert into ${listItems} (list_id, media_id, position, note, added_at)
			select list_id, ${into}, position, note, added_at from ${listItems}
			where media_id = ${from} on conflict do nothing`);
		await tx.execute(sql`insert into ${mediaTitles} (media_id, title, locale)
			select ${into}, title, locale from ${mediaTitles}
			where media_id = ${from} on conflict do nothing`);
		await tx.execute(sql`update users set favorite_order =
			array_replace(array_remove(favorite_order, ${into}::bigint), ${from}::bigint, ${into}::bigint)
			where ${from}::bigint = any(favorite_order)`);
		await tx
			.update(mediaExternalIds)
			.set({ mediaId: into, isPrimary: false })
			.where(eq(mediaExternalIds.mediaId, from));
		await tx.update(mediaRedirects).set({ mediaId: into }).where(eq(mediaRedirects.mediaId, from));
		await tx.insert(mediaRedirects).values({ fromId: from, mediaId: into }).onConflictDoNothing();
		await tx.delete(media).where(eq(media.id, from));
		return true;
	});
}
