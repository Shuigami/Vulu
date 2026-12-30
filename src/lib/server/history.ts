// Viewing history (#175): the member's journal across works, newest first, by Paris day. Built
// from activity_events (progress with `progress_after`, completions), nothing stored of its own.
import { titleSql } from './titles';
import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import type { MediaType } from '../labels';
import { startOfToday } from './calendar';
import type { Db } from './db';
import { activityEvents, episodes, libraryEntries, media, mediaTitles, seasons } from './db/schema';
import { entryPosterSql, groupJournal } from './library';
import { addDays, dayKey, parseFilters, periodDays, type Period } from './stats';

export type HistoryFilters = {
	types: MediaType[];
	period: Period;
	/** One Paris day (`?jour=`, from the stats calendar), instead of the period. */
	day: string | null;
	q: string;
	/** Imported events (shown, marked) or left out (`?imports=0`). */
	imports: boolean;
};

/** Filters from the URL, like the stats page (`?type=&period=`); everything by default. */
export function parseHistoryFilters(params: URLSearchParams, now = new Date()): HistoryFilters {
	const { types, period } = parseFilters(params, now);
	const day = params.get('jour');
	return {
		types,
		period: params.get('period') ? period : 'all',
		day: day && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day)) ? day : null,
		q: (params.get('q') ?? '').trim().slice(0, 100),
		imports: params.get('imports') !== '0'
	};
}

/** Events read per page; grouped ranges make fewer rows. */
export const HISTORY_PAGE = 100;
const SHOWN = ['episode', 'chapter', 'pages', 'volume', 'completed'] as const;

const midnight = (key: string) => startOfToday(new Date(`${key}T12:00:00Z`));
const unknownDate = sql<boolean>`(${activityEvents.precision} is not distinct from 'unknown')`;

/** Keyset cursor: dates unknown last, then newest first. */
type Cursor = { unknown: boolean; at: Date; id: number };
const cursorOf = (c: Cursor) => `${c.unknown ? 1 : 0}.${c.at.toISOString()}.${c.id}`;
export function parseCursor(raw: string | null): Cursor | null {
	const m = raw?.match(/^([01])\.(.+)\.(\d+)$/);
	const at = m && new Date(m[2]);
	return m && at && !Number.isNaN(at.getTime())
		? { unknown: m[1] === '1', at, id: Number(m[3]) }
		: null;
}

type EpisodeInfo = {
	id: number;
	season: number | null;
	number: number;
	title: string | null;
	stillUrl: string | null;
};

/** "Today", "March 2025", or null for an unknown date: the heading a row goes under. */
const groupKey = (at: Date, precision: string | null) =>
	precision === 'unknown'
		? null
		: precision === 'year'
			? dayKey(at).slice(0, 4)
			: precision === 'month'
				? dayKey(at).slice(0, 7)
				: dayKey(at);

export async function history(
	db: Db,
	userId: string,
	f: HistoryFilters,
	after: Cursor | null = null,
	now = new Date()
) {
	const span = f.day
		? { from: f.day, to: f.day }
		: f.period === 'all'
			? null
			: periodDays(f.period, now);
	// The quick start logs as an import, to stay out of the feeds, but only real ones have this key
	const imported = sql<boolean>`(${activityEvents.source} = 'import' and coalesce(${activityEvents.dedupKey}, '') like 'import:%')`;
	const pattern = f.q && `%${f.q.replace(/[\\%_]/g, '\\$&')}%`;
	const rows = await db
		.select({
			id: activityEvents.id,
			kind: activityEvents.kind,
			amount: activityEvents.amount,
			progressAfter: activityEvents.progressAfter,
			episodeId: activityEvents.episodeId,
			source: activityEvents.source,
			imported,
			occurredAt: activityEvents.occurredAt,
			precision: activityEvents.precision,
			unknown: unknownDate,
			mediaId: media.id,
			type: media.type,
			title: sql<string>`coalesce(${libraryEntries.edition} ->> 'title', ${titleSql()})`,
			posterUrl: entryPosterSql,
			// Which viewing a completion was (1 = the first): "Rewatch #1" from the second on
			viewing: sql<number | null>`case when ${activityEvents.kind} = 'completed' then (
				select count(*) from ${activityEvents} c where c.user_id = ${activityEvents.userId}
				and c.media_id = ${activityEvents.mediaId} and c.kind = 'completed'
				and (c.occurred_at, c.id) <= (${activityEvents.occurredAt}, ${activityEvents.id}))::int end`
		})
		.from(activityEvents)
		.innerJoin(media, eq(media.id, activityEvents.mediaId))
		.leftJoin(
			libraryEntries,
			and(
				eq(libraryEntries.userId, activityEvents.userId),
				eq(libraryEntries.mediaId, activityEvents.mediaId)
			)
		)
		.where(
			and(
				eq(activityEvents.userId, userId),
				// Rated events only give a completion its score (below)
				inArray(activityEvents.kind, [...SHOWN, 'rated']),
				f.types.length ? inArray(media.type, f.types) : undefined,
				f.imports ? undefined : sql`not ${imported}`,
				span
					? and(
							sql`not ${unknownDate}`,
							span.from ? gte(activityEvents.occurredAt, midnight(span.from)) : undefined,
							lt(activityEvents.occurredAt, midnight(addDays(span.to, 1)))
						)
					: undefined,
				pattern
					? sql`(f_unaccent(lower(${media.title})) like f_unaccent(lower(${pattern}))
						or exists (select 1 from ${mediaTitles} where ${mediaTitles.mediaId} = ${media.id}
						and f_unaccent(lower(${mediaTitles.title})) like f_unaccent(lower(${pattern}))))`
					: undefined,
				after
					? or(
							after.unknown ? undefined : sql`${unknownDate}`,
							and(
								sql`${unknownDate} = ${after.unknown}`,
								sql`(${activityEvents.occurredAt}, ${activityEvents.id}) < (${after.at}, ${after.id})`
							)
						)
					: undefined
			)
		)
		.orderBy(unknownDate, desc(activityEvents.occurredAt), desc(activityEvents.id))
		.limit(HISTORY_PAGE + 1);

	const page = rows.slice(0, HISTORY_PAGE);
	const last = page.at(-1);
	const next =
		rows.length > HISTORY_PAGE && last
			? cursorOf({ unknown: last.unknown, at: last.occurredAt, id: last.id })
			: null;

	// A score given the day a work was finished goes with its completion
	const scores = new Map(
		page
			.filter((r) => r.kind === 'rated')
			.map((r) => [`${r.mediaId}:${dayKey(r.occurredAt)}`, r.amount] as const)
			.reverse() // the latest rating of the day wins
	);
	// shortcut: a range split by a page boundary shows as two rows, fine for a history read by day
	const grouped = groupJournal(page.filter((r) => r.kind !== 'rated'));

	// The episodes a progress row starts and ends on, for "S2E5 · Title" and the still
	const wanted = grouped.filter(
		(r) =>
			r.kind === 'episode' && r.progressAfter !== null && (r.type === 'tv' || r.type === 'anime')
	);
	const eps = wanted.length
		? await db
				.select({
					mediaId: episodes.mediaId,
					absolute: episodes.absoluteNumber,
					id: episodes.id,
					number: episodes.number,
					season: seasons.number,
					title: episodes.title,
					stillUrl: episodes.stillUrl
				})
				.from(episodes)
				.leftJoin(seasons, eq(seasons.id, episodes.seasonId))
				.where(
					and(
						inArray(episodes.mediaId, [...new Set(wanted.map((r) => r.mediaId))]),
						inArray(episodes.absoluteNumber, [
							...new Set(
								wanted.flatMap((r) => [r.progressAfter!, r.progressAfter! - (r.amount ?? 1) + 1])
							)
						])
					)
				)
		: [];
	const episodeAt = new Map(
		eps.map(({ mediaId, absolute, ...e }) => [`${mediaId}:${absolute}`, e satisfies EpisodeInfo])
	);

	return {
		rows: grouped.map((r) => {
			const to = r.progressAfter;
			const from = to === null ? null : to - (r.amount ?? 1) + 1;
			return {
				id: r.id,
				ids: r.ids,
				kind: r.kind,
				amount: r.amount,
				progressAfter: to,
				imported: r.imported,
				mediaId: r.mediaId,
				type: r.type,
				title: r.title,
				posterUrl: r.posterUrl,
				group: groupKey(r.occurredAt, r.precision),
				viewing: r.viewing,
				score:
					r.kind === 'completed'
						? (scores.get(`${r.mediaId}:${dayKey(r.occurredAt)}`) ?? null)
						: null,
				fromEpisode: (from !== null && episodeAt.get(`${r.mediaId}:${from}`)) || null,
				toEpisode: (to !== null && episodeAt.get(`${r.mediaId}:${to}`)) || null
			};
		}),
		next
	};
}

export type HistoryRow = Awaited<ReturnType<typeof history>>['rows'][number];
