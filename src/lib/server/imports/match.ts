// Rows an import could not match: the member picks the work, and the row's score, dates and
// progress go to it as the import would have written them.
import { and, desc, eq, gt, inArray, or, sql } from 'drizzle-orm';
import type { Db } from '../db';
import { importJobs, media } from '../db/schema';
import { MEDIA_TYPES, type MediaType } from '../../labels';
import { saveImportedEntry } from './run';
import type { ImportedEntry, ImportSource, Unmatched } from './types';

/** Where to look for a row: sources file shows, anime and miniseries differently. */
export const matchTypes = (type: MediaType): MediaType[] =>
	type === 'movie'
		? ['movie', 'tv', 'anime']
		: type === 'tv' || type === 'anime'
			? ['tv', 'anime', 'movie']
			: MEDIA_TYPES.filter((t) => t === type);

/** The row's entry on a work of `type`: a count of another unit means nothing there. */
export function entryFor(entry: ImportedEntry, from: MediaType, to: MediaType): ImportedEntry {
	const series = (t: MediaType) => t === 'tv' || t === 'anime';
	return from === to || (series(from) && series(to))
		? entry
		: { ...entry, progress: 0, progressSecondary: 0, edition: null };
}

/** The user's import and its row `id`, null when gone. */
export async function unmatchedRow(db: Db, userId: string, importId: number, id: string) {
	const [job] = await db
		.select({ unmatched: importJobs.unmatched })
		.from(importJobs)
		.where(and(eq(importJobs.id, importId), eq(importJobs.userId, userId)));
	return (job?.unmatched as Unmatched[] | undefined)?.find((u) => u.id === id) ?? null;
}

/**
 * Takes the row out of the import's unmatched ones, and with a work adds it to the library with
 * the row's entry (an entry already there is kept). Null when the row is gone: a second tap.
 */
export async function settleRow(
	db: Db,
	userId: string,
	importId: number,
	id: string,
	mediaId: number | null
): Promise<'imported' | 'kept' | 'ignored' | null> {
	return db.transaction(async (tx) => {
		const [job] = await tx
			.select()
			.from(importJobs)
			.where(and(eq(importJobs.id, importId), eq(importJobs.userId, userId)))
			.for('update');
		const rows = (job?.unmatched ?? []) as Unmatched[];
		const row = rows.find((u) => u.id === id);
		if (!row) return null;
		let outcome: 'imported' | 'kept' | 'ignored' = 'ignored';
		if (mediaId !== null && row.entry) {
			const [work] = await tx.select({ type: media.type }).from(media).where(eq(media.id, mediaId));
			if (!work) return null;
			const entry = entryFor(row.entry, row.type, work.type);
			outcome = await saveImportedEntry(
				tx as unknown as Db,
				userId,
				mediaId,
				job.source as ImportSource,
				entry
			);
		}
		const stats = { ...job.stats } as Record<string, number>;
		if (outcome !== 'ignored') {
			stats.unmatched = Math.max(0, (stats.unmatched ?? 0) - 1);
			stats[outcome] = (stats[outcome] ?? 0) + 1;
		}
		await tx
			.update(importJobs)
			.set({ unmatched: rows.filter((u) => u !== row), stats })
			.where(eq(importJobs.id, importId));
		return outcome;
	});
}

/** The import the home page tells about: running, or finished in the last three days. */
export async function latestImport(db: Db, userId: string) {
	const [job] = await db
		.select({
			id: importJobs.id,
			source: importJobs.source,
			status: importJobs.status,
			error: importJobs.error,
			stats: importJobs.stats,
			left: sql<number>`jsonb_array_length(${importJobs.unmatched})`.mapWith(Number)
		})
		.from(importJobs)
		.where(
			and(
				eq(importJobs.userId, userId),
				or(
					inArray(importJobs.status, ['pending', 'running']),
					gt(importJobs.finishedAt, sql`now() - interval '3 days'`)
				)
			)
		)
		.orderBy(desc(importJobs.createdAt))
		.limit(1);
	return job ?? null;
}
