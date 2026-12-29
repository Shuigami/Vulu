// Quick start (#130): a new member swipes through popular works to fill an empty library.
// "Seen" completes the work without a date, "current" starts it, "want to" plans it; all are marked like an import
// (`source: 'import'`), so the feeds and "popular on Vulu" do not see a burst of activity.
import { and, eq } from 'drizzle-orm';
import type { Db } from './db';
import { dismissedWorks, libraryEntries, mediaExternalIds } from './db/schema';
import { updateEntry } from './library';

export type QuickChoice = 'seen' | 'want' | 'current';

/** A work offered on the quick start screen: in the catalogue, or a provider result. */
export type QuickCard = {
	key: string;
	mediaId: number | null;
	provider: string | null;
	externalId: string | null;
	type: string;
	title: string;
	posterUrl: string | null;
	year: number | null;
};

/** The works already in the user's library, to leave out of the cards. */
export async function libraryMediaIds(db: Db, userId: string) {
	const rows = await db
		.select({ mediaId: libraryEntries.mediaId })
		.from(libraryEntries)
		.where(eq(libraryEntries.userId, userId));
	return new Set(rows.map((r) => r.mediaId));
}

/** The works of the catalogue the user set aside with "Not for me" (#176). */
export async function dismissedMediaIds(db: Db, userId: string) {
	const rows = await db
		.select({ mediaId: mediaExternalIds.mediaId })
		.from(dismissedWorks)
		.innerJoin(
			mediaExternalIds,
			and(
				eq(mediaExternalIds.provider, dismissedWorks.provider),
				eq(mediaExternalIds.externalId, dismissedWorks.externalId)
			)
		)
		.where(eq(dismissedWorks.userId, userId));
	return rows.map((r) => r.mediaId);
}

/**
 * Cards from several sources, taking one of each in turn (so the types alternate), without
 * duplicates nor works already in the library.
 */
export function interleave(sources: QuickCard[][], known: Set<number>, limit = 60) {
	const out: QuickCard[] = [];
	const taken = new Set<string>();
	const ids = (c: QuickCard) => [c.key, ...(c.mediaId === null ? [] : [`media:${c.mediaId}`])];
	for (let i = 0; out.length < limit && sources.some((s) => i < s.length); i++)
		for (const s of sources) {
			const card = s[i];
			if (!card || out.length >= limit) continue;
			if (ids(card).some((k) => taken.has(k))) continue;
			if (card.mediaId !== null && known.has(card.mediaId)) continue;
			for (const k of ids(card)) taken.add(k);
			out.push(card);
		}
	return out;
}

/**
 * Adds a work seen (completed, date unknown, optionally rated out of 100), in progress or wanted
 * (planned).
 * Only a work not in the library yet: an existing entry is never changed. Returns whether added.
 */
export async function quickAdd(
	db: Db,
	userId: string,
	mediaId: number,
	choice: QuickChoice,
	score: number | null = null
) {
	const [created] = await db
		.insert(libraryEntries)
		.values({ userId, mediaId })
		.onConflictDoNothing()
		.returning({ id: libraryEntries.id });
	if (!created) return false;
	if (choice !== 'want')
		await updateEntry(
			db,
			userId,
			created.id,
			{
				status: choice === 'seen' ? 'completed' : 'in_progress',
				seenBefore: true,
				...(choice === 'seen' && score !== null && { score })
			},
			{ source: 'import' }
		);
	return true;
}

/** Rates a work just marked seen from the quick start (the star row under the next card). */
export async function quickRate(db: Db, userId: string, mediaId: number, score: number) {
	const [entry] = await db
		.select({ id: libraryEntries.id })
		.from(libraryEntries)
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.mediaId, mediaId)));
	return (
		!!entry && (await updateEntry(db, userId, entry.id, { score }, { source: 'import' })) === true
	);
}
