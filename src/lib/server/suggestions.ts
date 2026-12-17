// More suggestion shelves on the home page (#176), each with its reason: "Because you watched X",
// "Continue the saga", "Your planned list", and "Not for me" on any suggestion.
import { titleSql } from './titles';
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Locale } from '../i18n';
import { dateFormat, dayKey } from './calendar';
import type { Db } from './db';
import { dismissedWorks, libraryEntries, media, mediaExternalIds } from './db/schema';
import {
	dismissedKeys,
	drawSeeds,
	keyOf,
	lastSeenSql,
	oncePerWork,
	seedWeight,
	type DiscoverItem
} from './discover';
import { entryPosterSql } from './library';
import type { Provider } from './providers/types';
import { relatedWorks, similarWorks, type RelatedWork } from './related';

/** A shelf shows only with this many works. */
export const SHELF_MIN = 4;

/**
 * "Because you watched / read X": the recommendations of one of the three works the member
 * watched last (completed or in progress, not rated low), the latest most often, changing daily.
 * Books have none. Null when too few are left.
 */
export async function becauseYouLiked(db: Db, boss: PgBoss, userId: string, now = new Date()) {
	const recent = await db
		.select({
			mediaId: media.id,
			title: titleSql(),
			type: media.type,
			isFavorite: libraryEntries.isFavorite,
			score: libraryEntries.score,
			lastSeen: lastSeenSql.mapWith((v) => new Date(v))
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				ne(media.type, 'book'),
				inArray(libraryEntries.status, ['completed', 'in_progress']),
				or(isNull(libraryEntries.score), gte(libraryEntries.score, 60))
			)
		)
		.orderBy(desc(lastSeenSql))
		.limit(3);
	// Another draw than "Picked for you", so the two shelves differ
	const [seed] = drawSeeds(
		recent.map((r) => ({ ...r, weight: seedWeight(r, now) })),
		1,
		`because:${userId}:${dayKey(now)}`
	);
	if (!seed) return null;
	const dismissed = await dismissedKeys(db, userId);
	const items = (await similarWorks(db, boss, seed.mediaId, userId)).filter(
		(r) => !dismissed.has(keyOf(r))
	);
	return items.length >= SHELF_MIN ? { title: seed.title, type: seed.type, items } : null;
}

/**
 * "Continue the saga": what follows the works the member finished last (sequels, the next parts
 * of a film saga) and is not in their library yet, each with the work it follows.
 */
export async function continueSaga(db: Db, boss: PgBoss, userId: string) {
	const done = await db
		.select({ mediaId: media.id, title: titleSql(), startDate: media.startDate })
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.status, 'completed')))
		.orderBy(desc(lastSeenSql))
		.limit(4);
	const settled = await Promise.allSettled(
		// The home page's other provider shelves wait as long (the default job timeout)
		done.map((d) => relatedWorks(db, boss, d.mediaId, userId, 8000))
	);
	const dismissed = await dismissedKeys(db, userId);
	const items = oncePerWork(
		done.flatMap((d, i) => {
			const r = settled[i];
			if (r.status !== 'fulfilled') return [];
			return pickNext(r.value, d.startDate).map((w) => ({ ...w, after: d.title }));
		})
	).filter(
		(r, i, all) => !dismissed.has(keyOf(r)) && all.findIndex((o) => keyOf(o) === keyOf(r)) === i
	);
	// What comes next is worth a shelf even alone
	return items.length ? items.slice(0, 18) : null;
}

/**
 * Of a finished work's relations, what comes next and is not in the library: sequels, and the
 * parts of its saga released after it (undated ones too: not out yet).
 */
export function pickNext(related: RelatedWork[], released: string | null) {
	return related.filter(
		(r) =>
			r.status === null &&
			(r.relation === 'sequel' ||
				(r.relation === 'collection' && (!released || !r.releaseDate || r.releaseDate > released)))
	);
}

/** "Your planned list": the oldest planned works, to bring them back to mind. */
export async function plannedShelf(db: Db, userId: string, locale: Locale) {
	const rows = await db
		.select({
			mediaId: media.id,
			title: sql<string>`coalesce(${libraryEntries.edition} ->> 'title', ${titleSql()})`,
			type: media.type,
			posterUrl: entryPosterSql,
			createdAt: libraryEntries.createdAt
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				eq(libraryEntries.status, 'planned'),
				eq(libraryEntries.notInterested, false)
			)
		)
		.orderBy(asc(libraryEntries.createdAt))
		.limit(18);
	const since = dateFormat(locale, { month: 'short', year: 'numeric' });
	return rows.length >= SHELF_MIN
		? rows.map(({ createdAt, ...r }) => ({ ...r, since: since.format(createdAt) }))
		: [];
}

/** The work a dismissal names: a provider result, or a catalogue work by its primary id. */
async function primaryOf(db: Db, mediaId: number) {
	const [row] = await db
		.select({ provider: mediaExternalIds.provider, externalId: mediaExternalIds.externalId })
		.from(mediaExternalIds)
		.where(and(eq(mediaExternalIds.mediaId, mediaId), eq(mediaExternalIds.isPrimary, true)));
	return row ?? null;
}

type Work = { mediaId: number } | { provider: Provider; externalId: string };

/** "Not for me" (#176), or back: false when the work is unknown. */
export async function dismissWork(db: Db, userId: string, work: Work, on: boolean) {
	const key = 'mediaId' in work ? await primaryOf(db, work.mediaId) : work;
	if (!key) return false;
	if (on)
		await db
			.insert(dismissedWorks)
			.values({ userId, ...key })
			.onConflictDoNothing();
	else
		await db
			.delete(dismissedWorks)
			.where(
				and(
					eq(dismissedWorks.userId, userId),
					eq(dismissedWorks.provider, key.provider),
					eq(dismissedWorks.externalId, key.externalId)
				)
			);
	return true;
}

/** Whether the user set the work aside. */
export async function isDismissed(db: Db, userId: string, mediaId: number) {
	const key = await primaryOf(db, mediaId);
	if (!key) return false;
	const [row] = await db
		.select({ userId: dismissedWorks.userId })
		.from(dismissedWorks)
		.where(
			and(
				eq(dismissedWorks.userId, userId),
				eq(dismissedWorks.provider, key.provider),
				eq(dismissedWorks.externalId, key.externalId)
			)
		);
	return !!row;
}

export type SagaItem = DiscoverItem & { after: string };
