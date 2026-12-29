import { titleSql } from './titles';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { libraryEntries, media } from './db/schema.ts';
import { entryPosterSql, entryTotalSql } from './library';
import type { MediaType } from '../labels';

/**
 * "Tonight" (#134): what fits the evening's time, from the member's own library. In-progress and
 * planned movies and shows; ready-to-watch episodes first. Never longer than the time picked: a
 * movie without a known runtime is left out, an episode without one takes the show's runtime,
 * else a typical length (`TYPICAL_EPISODE`). "2 h+" means up to 4 h, long films included.
 */
export const TONIGHT_MINUTES = [30, 60, 240] as const;
export type TonightMinutes = (typeof TONIGHT_MINUTES)[number];
const TYPICAL_EPISODE = { tv: 45, anime: 24 } as const;

export type TonightCandidate = {
	entryId: number;
	mediaId: number;
	type: 'movie' | 'tv' | 'anime';
	title: string;
	posterUrl: string | null;
	status: 'in_progress' | 'planned';
	progress: number;
	totalUnits: number | null;
	runtimeMinutes: number | null;
	/** The next episodes out, in order, with their runtime when known (shows only). */
	next: (number | null)[];
	/** Episodes are known for this show (else the count comes from `totalUnits`). */
	hasEpisodes: boolean;
};

export type TonightPick = {
	entryId: number;
	mediaId: number;
	type: MediaType;
	/** Reading: what `count` counts. */
	unit?: 'page' | 'chapter';
	title: string;
	posterUrl: string | null;
	status: TonightCandidate['status'];
	progress: number;
	/** Episodes, chapters or pages that fit (1 for a movie). */
	count: number;
	minutes: number;
};

/** The best picks for `minutes`: ready episodes of shows in progress, then in progress, then planned. */
export function pickTonight(candidates: TonightCandidate[], minutes: number, limit = 3) {
	const picks: (TonightPick & { rank: number; order: number })[] = [];
	candidates.forEach((c, order) => {
		const base = {
			entryId: c.entryId,
			mediaId: c.mediaId,
			type: c.type,
			title: c.title,
			posterUrl: c.posterUrl,
			status: c.status,
			progress: c.progress
		};
		if (c.type === 'movie') {
			if (!c.runtimeMinutes || c.runtimeMinutes > minutes) return;
			const rank = c.status === 'in_progress' ? 1 : 2;
			picks.push({ ...base, count: 1, minutes: c.runtimeMinutes, rank, order });
			return;
		}
		const each = c.runtimeMinutes || TYPICAL_EPISODE[c.type];
		const lengths = c.hasEpisodes
			? c.next.map((r) => r || each)
			: Array.from(
					{ length: Math.min(12, Math.max(0, (c.totalUnits ?? c.progress + 12) - c.progress)) },
					() => each
				);
		let count = 0;
		let used = 0;
		for (const l of lengths) {
			if (used + l > minutes) break;
			used += l;
			count++;
		}
		if (!count) return;
		const rank = c.status === 'planned' ? 2 : c.hasEpisodes && c.next.length ? 0 : 1;
		picks.push({ ...base, count, minutes: used, rank, order });
	});
	return picks
		.sort((a, b) => a.rank - b.rank || a.order - b.order)
		.slice(0, limit)
		.map((p): TonightPick => {
			const { rank, order, ...pick } = p;
			void rank;
			void order;
			return pick;
		});
}

/** Works offered per time: three shown, the others behind "Something else". */
export const TONIGHT_PICKS = 12;

/** Typical reading times, in minutes: no source gives any. */
const READING = { page: 1.5, manga: 6, chapter: 20 } as const;
/** Nobody plans a four hour read: "2 h+" means two. */
const READING_MAX = 120;

export type ReadingCandidate = {
	entryId: number;
	mediaId: number;
	type: 'manga' | 'book';
	title: string;
	posterUrl: string | null;
	status: 'in_progress' | 'planned';
	progress: number;
	total: number | null;
	bookUnit: string | null;
};

/** "Tonight", to read: how many chapters or pages fit, works in progress first. */
export function pickReading(
	candidates: ReadingCandidate[],
	minutes: number,
	limit = TONIGHT_PICKS
): TonightPick[] {
	const time = Math.min(minutes, READING_MAX);
	return candidates
		.flatMap(({ total, bookUnit, ...c }) => {
			const unit =
				c.type === 'manga' || bookUnit === 'chapters' ? ('chapter' as const) : ('page' as const);
			const each =
				unit === 'page' ? READING.page : READING[c.type === 'manga' ? 'manga' : 'chapter'];
			const left = total ? total - c.progress : Infinity;
			const count = Math.min(Math.floor(time / each), left);
			return count > 0 ? [{ ...c, unit, count, minutes: Math.round(count * each) }] : [];
		})
		.sort((a, b) => Number(b.status === 'in_progress') - Number(a.status === 'in_progress'))
		.slice(0, limit);
}

/** Books and manga in progress or planned, most recently touched first. */
export async function readingCandidates(db: Db, userId: string): Promise<ReadingCandidate[]> {
	const rows = await db
		.select({
			entryId: libraryEntries.id,
			mediaId: media.id,
			type: media.type,
			title: titleSql(),
			posterUrl: entryPosterSql,
			status: libraryEntries.status,
			progress: libraryEntries.progress,
			total: entryTotalSql,
			bookUnit: libraryEntries.bookUnit
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				inArray(libraryEntries.status, ['in_progress', 'planned']),
				inArray(media.type, ['manga', 'book']),
				eq(libraryEntries.notInterested, false)
			)
		)
		.orderBy(
			sql`${libraryEntries.status} = 'in_progress' desc`,
			sql`${libraryEntries.updatedAt} desc`
		)
		.limit(40);
	return rows as ReadingCandidate[];
}

/** The member's candidates, most recently touched first, with the next aired episodes. */
export async function tonightCandidates(
	db: Db,
	userId: string,
	now = new Date()
): Promise<TonightCandidate[]> {
	const rows = await db
		.select({
			entryId: libraryEntries.id,
			mediaId: media.id,
			type: media.type,
			title: titleSql(),
			posterUrl: media.posterUrl,
			status: libraryEntries.status,
			progress: libraryEntries.progress,
			totalUnits: sql<
				number | null
			>`coalesce(${libraryEntries.totalUnitsOverride}, ${media.totalUnits})`,
			runtimeMinutes: media.runtimeMinutes
		})
		.from(libraryEntries)
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, userId),
				inArray(libraryEntries.status, ['in_progress', 'planned']),
				inArray(media.type, ['movie', 'tv', 'anime']),
				eq(libraryEntries.notInterested, false)
			)
		)
		.orderBy(
			sql`${libraryEntries.status} = 'in_progress' desc`,
			sql`${libraryEntries.updatedAt} desc`
		)
		.limit(40);
	const shows = rows.filter((r) => r.type !== 'movie');
	// Up to 12 aired episodes past each show's progress, in order; and which shows have episodes
	const next = new Map<number, (number | null)[]>();
	const known = new Set<number>();
	if (shows.length) {
		const values = sql.join(
			shows.map((s) => sql`(${s.mediaId}::bigint, ${s.progress}::int)`),
			sql`, `
		);
		const { rows: found } = await db.execute<{
			media_id: string;
			n: number | null;
			runtime_minutes: number | null;
			known: boolean;
		}>(sql`
			select p.media_id, e.absolute_number as n, e.runtime_minutes,
				exists (select 1 from episodes k where k.media_id = p.media_id
					and k.absolute_number is not null) as known
			from (values ${values}) as p(media_id, progress)
			left join lateral (
				select runtime_minutes, absolute_number from episodes
				where media_id = p.media_id and absolute_number > p.progress and air_date <= ${now}
				order by absolute_number limit 12
			) e on true
			order by p.media_id, e.absolute_number`);
		for (const e of found) {
			const id = Number(e.media_id);
			if (!e.known) continue;
			known.add(id);
			// The left join gives a row with nulls when nothing is out past the progress
			if (e.n === null) continue;
			next.set(id, [...(next.get(id) ?? []), e.runtime_minutes]);
		}
	}
	return rows.map((r) => ({
		...r,
		type: r.type as TonightCandidate['type'],
		status: r.status as TonightCandidate['status'],
		next: next.get(r.mediaId) ?? [],
		hasEpisodes: known.has(r.mediaId)
	}));
}
