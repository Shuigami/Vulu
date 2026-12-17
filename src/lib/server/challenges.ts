// Yearly challenge (#81): a goal of completed works per media type for a year (Paris time),
// set on the stats page, shown on the profile and as a share card.
import { and, eq, sql } from 'drizzle-orm';
import { MEDIA_TYPES, type MediaType } from '../labels';
import { currentMonth, TIMEZONE } from './calendar';
import type { Db } from './db';
import { activityEvents, challenges, libraryEntries, media, users } from './db/schema';
import { visibleTo } from './social';

export const GOAL_MAX = 10_000;

/** Years a goal can be set for: this one, and the next during December. */
export function challengeYears(now = new Date()) {
	const [y, m] = currentMonth(now).split('-').map(Number);
	return m === 12 ? [y, y + 1] : [y];
}

export type ChallengeGoal = { type: MediaType; goal: number; done: number };

/** The user's goals for `year`, in MEDIA_TYPES order, with the works completed that year. */
export async function challengeOf(
	db: Db,
	userId: string,
	year: number,
	viewerId: string
): Promise<ChallengeGoal[]> {
	const goals = await db
		.select({ type: challenges.type, goal: challenges.goal })
		.from(challenges)
		.where(and(eq(challenges.userId, userId), eq(challenges.year, year)));
	if (!goals.length) return [];
	const done = await db
		.select({ type: media.type, count: sql<number>`count(*)::int` })
		.from(activityEvents)
		.innerJoin(users, eq(users.id, activityEvents.userId))
		.innerJoin(
			libraryEntries,
			and(
				eq(libraryEntries.userId, activityEvents.userId),
				eq(libraryEntries.mediaId, activityEvents.mediaId)
			)
		)
		.innerJoin(media, eq(media.id, activityEvents.mediaId))
		.where(
			and(
				eq(activityEvents.userId, userId),
				eq(activityEvents.kind, 'completed'),
				sql`extract(year from ${activityEvents.occurredAt} at time zone ${TIMEZONE}) = ${year}`,
				// Undated completions (#102) keep the logging moment, which says nothing of the year
				sql`${activityEvents.precision} is distinct from 'unknown'`,
				visibleTo(viewerId)
			)
		)
		.groupBy(media.type);
	return MEDIA_TYPES.flatMap((type) => {
		const g = goals.find((x) => x.type === type);
		return g ? [{ type, goal: g.goal, done: done.find((d) => d.type === type)?.count ?? 0 }] : [];
	});
}

/** Replaces the user's goals for `year`; a type without a goal (0, empty) has none. */
export async function setGoals(
	db: Db,
	userId: string,
	year: number,
	goals: Partial<Record<MediaType, number>>
) {
	const rows = MEDIA_TYPES.flatMap((type) => {
		const goal = goals[type];
		return goal && goal > 0 ? [{ userId, year, type, goal: Math.min(goal, GOAL_MAX) }] : [];
	});
	await db.transaction(async (tx) => {
		await tx
			.delete(challenges)
			.where(and(eq(challenges.userId, userId), eq(challenges.year, year)));
		if (rows.length) await tx.insert(challenges).values(rows);
	});
}

/** The yearly goals posted by the challenge form (stats, settings), null when invalid. */
export function readGoals(form: FormData) {
	const year = Number(form.get('year'));
	if (!challengeYears().includes(year)) return null;
	const goals: Partial<Record<MediaType, number>> = {};
	for (const type of MEDIA_TYPES) {
		const raw = String(form.get(type) ?? '').trim();
		const goal = raw === '' ? 0 : Number(raw);
		if (!Number.isInteger(goal) || goal < 0 || goal > GOAL_MAX) return null;
		goals[type] = goal;
	}
	return { year, goals };
}
