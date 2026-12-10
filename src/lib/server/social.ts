// Social: follows, public profiles and the activity feed of followed users.
import { and, desc, eq, gte, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { messages, type Locale } from '../i18n';
import { timeAgo } from './calendar';
import type { Db } from './db';
import {
	activityEvents,
	eventComments,
	eventReactions,
	follows,
	libraryEntries,
	media,
	reviewLikes,
	users
} from './db/schema';
import { COMMENT_MAX, REACTIONS } from '../labels';

/**
 * Visibility rule for entries and events (needs `users` and `library_entries` in the query):
 * the owner sees everything; others only see non-private profiles and entries not hidden.
 */
export const visibleTo = (viewerId: string) =>
	or(
		eq(users.id, viewerId),
		and(ne(users.profileVisibility, 'private'), eq(libraryEntries.isPrivate, false))
	);

/** Journal events shown in feeds; progress events (episodes, pages) would be noise. */
export const FEED_KINDS = ['started', 'completed', 'rated'] as const;

const publicUser = {
	id: users.id,
	username: users.username,
	displayName: users.displayName,
	avatarUrl: users.avatarUrl
};

/** Follows a non-private user by username; false if not found, private or oneself. */
export async function follow(db: Db, followerId: string, username: string) {
	const [target] = await db
		.select({ id: users.id })
		.from(users)
		.where(and(eq(users.username, username), ne(users.profileVisibility, 'private')));
	if (!target || target.id === followerId) return false;
	await db.insert(follows).values({ followerId, followeeId: target.id }).onConflictDoNothing();
	return true;
}

export async function unfollow(db: Db, followerId: string, username: string) {
	await db
		.delete(follows)
		.where(
			and(
				eq(follows.followerId, followerId),
				eq(
					follows.followeeId,
					sql`(select ${users.id} from ${users} where ${users.username} = ${username})`
				)
			)
		);
}

/** A member's public fields, or null when unknown or private to `viewerId`. */
export async function findUser(db: Db, username: string, viewerId: string) {
	const [user] = await db
		.select({ ...publicUser, profileVisibility: users.profileVisibility })
		.from(users)
		.where(eq(users.username, username));
	if (!user || (user.profileVisibility === 'private' && user.id !== viewerId)) return null;
	return user;
}

/** A profile as seen by `viewerId`, or null when it does not exist or is private. */
/**
 * What a member is watching and reading (the `now.png` widget, #79): their latest in-progress
 * entries as a signed-out visitor (`anonymousId`) sees them; null for an unknown or private profile.
 */
export async function nowInProgress(db: Db, username: string, anonymousId: string, limit = 3) {
	const [user] = await db
		.select({ ...publicUser, profileVisibility: users.profileVisibility })
		.from(users)
		.where(eq(users.username, username));
	if (!user || user.profileVisibility === 'private') return null;
	const items = await db
		.select({
			type: media.type,
			title: media.title,
			posterUrl: media.posterUrl,
			progress: libraryEntries.progress,
			total: sql<number | null>`coalesce(${libraryEntries.totalUnitsOverride}, ${media.totalUnits})`
		})
		.from(libraryEntries)
		.innerJoin(users, eq(users.id, libraryEntries.userId))
		.innerJoin(media, eq(media.id, libraryEntries.mediaId))
		.where(
			and(
				eq(libraryEntries.userId, user.id),
				eq(libraryEntries.status, 'in_progress'),
				visibleTo(anonymousId)
			)
		)
		.orderBy(desc(libraryEntries.updatedAt))
		.limit(limit);
	return { user, items };
}

export const FAVORITES_SHOWN = 12;
// Favorites not placed yet (new ones) first, newest first, then the chosen order
const favoritesOrder = [
	sql`array_position(${users.favoriteOrder}, ${libraryEntries.mediaId}) nulls first`,
	desc(libraryEntries.updatedAt)
];

/** Moves one of the user's shown favorites one place earlier or later. */
export async function moveFavorite(db: Db, userId: string, mediaId: number, earlier: boolean) {
	await db.transaction(async (tx) => {
		await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
		const ids = (
			await tx
				.select({ id: libraryEntries.mediaId })
				.from(libraryEntries)
				.innerJoin(users, eq(users.id, libraryEntries.userId))
				.where(and(eq(libraryEntries.userId, userId), eq(libraryEntries.isFavorite, true)))
				.orderBy(...favoritesOrder)
				.limit(FAVORITES_SHOWN)
		).map((r) => r.id);
		const i = ids.indexOf(mediaId);
		const j = earlier ? i - 1 : i + 1;
		if (i < 0 || j < 0 || j >= ids.length) return;
		[ids[i], ids[j]] = [ids[j], ids[i]];
		await tx.update(users).set({ favoriteOrder: ids }).where(eq(users.id, userId));
	});
}

export async function profileByUsername(db: Db, username: string, viewerId: string) {
	const [user] = await db
		.select({
			...publicUser,
			profileVisibility: users.profileVisibility,
			createdAt: users.createdAt
		})
		.from(users)
		.where(eq(users.username, username));
	if (!user || (user.profileVisibility === 'private' && user.id !== viewerId)) return null;

	const visibleEntries = and(eq(libraryEntries.userId, user.id), visibleTo(viewerId));
	const [followers, following, isFollowing, completed, favorites] = await Promise.all([
		db.$count(follows, eq(follows.followeeId, user.id)),
		db.$count(follows, eq(follows.followerId, user.id)),
		db.$count(follows, and(eq(follows.followerId, viewerId), eq(follows.followeeId, user.id))),
		db
			.select({ type: media.type, count: sql<number>`count(*)::int` })
			.from(libraryEntries)
			.innerJoin(users, eq(users.id, libraryEntries.userId))
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.where(and(visibleEntries, eq(libraryEntries.status, 'completed')))
			.groupBy(media.type),
		db
			.select({
				mediaId: media.id,
				title: media.title,
				type: media.type,
				posterUrl: media.posterUrl,
				score: libraryEntries.score
			})
			.from(libraryEntries)
			.innerJoin(users, eq(users.id, libraryEntries.userId))
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.where(and(visibleEntries, eq(libraryEntries.isFavorite, true)))
			.orderBy(...favoritesOrder)
			.limit(FAVORITES_SHOWN)
	]);
	return {
		user,
		followers,
		following,
		isFollowing: isFollowing > 0,
		isSelf: user.id === viewerId,
		completed,
		favorites
	};
}

/** Followers or followed users of `userId`, hiding private profiles. */
export function followList(db: Db, userId: string, which: 'followers' | 'following') {
	const [mine, theirs] =
		which === 'followers'
			? [follows.followeeId, follows.followerId]
			: [follows.followerId, follows.followeeId];
	return db
		.select(publicUser)
		.from(follows)
		.innerJoin(users, eq(users.id, theirs))
		.where(and(eq(mine, userId), ne(users.profileVisibility, 'private')))
		.orderBy(desc(follows.createdAt))
		.limit(200);
}

/** Members whose username or display name starts with `q`, private profiles excluded. */
export function searchUsers(db: Db, q: string, limit = 5) {
	const prefix = `${q.replace(/[\\%_]/g, '\\$&')}%`;
	return db
		.select(publicUser)
		.from(users)
		.where(
			and(
				ne(users.profileVisibility, 'private'),
				or(ilike(users.username, prefix), ilike(users.displayName, prefix))
			)
		)
		.orderBy(users.username)
		.limit(limit);
}

export type FeedItem = Awaited<ReturnType<typeof feed>>['items'][number];

/**
 * Recent activity of the users `viewerId` follows (or of one user with `userId`), newest first.
 * Imports are left out (an import would flood the feed). Events written by one change
 * (e.g. completed + rated) share their timestamp and are merged into one item.
 */
export async function feed(
	db: Db,
	opts: { viewerId: string; userId?: string; eventId?: number; before?: Date; limit?: number }
) {
	const limit = opts.limit ?? 30;
	const rows = await db
		.select({
			id: activityEvents.id,
			kind: activityEvents.kind,
			amount: activityEvents.amount,
			occurredAt: activityEvents.occurredAt,
			userId: users.id,
			username: users.username,
			displayName: users.displayName,
			avatarUrl: users.avatarUrl,
			mediaId: media.id,
			title: media.title,
			type: media.type,
			posterUrl: media.posterUrl
		})
		.from(activityEvents)
		.innerJoin(users, eq(users.id, activityEvents.userId))
		.innerJoin(media, eq(media.id, activityEvents.mediaId))
		.innerJoin(
			libraryEntries,
			and(
				eq(libraryEntries.userId, activityEvents.userId),
				eq(libraryEntries.mediaId, activityEvents.mediaId)
			)
		)
		.where(
			and(
				opts.eventId
					? eq(activityEvents.id, opts.eventId)
					: opts.userId
						? eq(activityEvents.userId, opts.userId)
						: inArray(
								activityEvents.userId,
								db
									.select({ id: follows.followeeId })
									.from(follows)
									.where(eq(follows.followerId, opts.viewerId))
							),
				visibleTo(opts.viewerId),
				inArray(activityEvents.kind, [...FEED_KINDS]),
				ne(activityEvents.source, 'import'),
				// A completion with no date has no place in a timeline (#102)
				sql`${activityEvents.precision} is distinct from 'unknown'`,
				opts.before ? lt(activityEvents.occurredAt, opts.before) : undefined
			)
		)
		.orderBy(desc(activityEvents.occurredAt), desc(activityEvents.id))
		.limit(limit);

	// A full page may cut a group of same-time events: leave that group for the next page
	let page = rows;
	if (rows.length === limit) {
		const last = rows.at(-1)!.occurredAt.getTime();
		const kept = rows.filter((r) => r.occurredAt.getTime() !== last);
		if (kept.length) page = kept;
	}

	const items: (Omit<(typeof rows)[number], 'kind' | 'amount'> & {
		kinds: (typeof FEED_KINDS)[number][];
		score: number | null;
	})[] = [];
	for (const { kind, amount, ...row } of page) {
		const prev = items.at(-1);
		const same =
			prev &&
			prev.userId === row.userId &&
			prev.mediaId === row.mediaId &&
			prev.occurredAt.getTime() === row.occurredAt.getTime();
		const item = same ? prev : { ...row, kinds: [], score: null };
		item.kinds.push(kind as (typeof FEED_KINDS)[number]);
		if (kind === 'rated') item.score = amount;
		if (!same) items.push(item);
	}
	const social = await eventSocial(
		db,
		opts.viewerId,
		items.map((i) => i.id)
	);
	return {
		items: items.map((i) => ({
			...i,
			reactions: social.reactions.filter((r) => r.eventId === i.id),
			comments: social.comments
				.filter((c) => c.eventId === i.id)
				// The author and the event's owner may delete a comment
				.map((c) => ({ ...c, canDelete: c.userId === opts.viewerId || i.userId === opts.viewerId }))
		})),
		next: rows.length === limit ? page.at(-1)!.occurredAt : null
	};
}

/** Reactions (per emoji, with the viewer's) and comments of feed events, oldest comment first. */
async function eventSocial(db: Db, viewerId: string, eventIds: number[]) {
	if (!eventIds.length) return { reactions: [], comments: [] };
	const [reactions, comments] = await Promise.all([
		db
			.select({
				eventId: eventReactions.eventId,
				emoji: eventReactions.emoji,
				count: sql<number>`count(*)::int`,
				mine: sql<boolean>`bool_or(${eventReactions.userId} = ${viewerId})`
			})
			.from(eventReactions)
			.where(inArray(eventReactions.eventId, eventIds))
			.groupBy(eventReactions.eventId, eventReactions.emoji)
			.orderBy(desc(sql`count(*)`), eventReactions.emoji),
		db
			.select({
				id: eventComments.id,
				eventId: eventComments.eventId,
				body: eventComments.body,
				createdAt: eventComments.createdAt,
				userId: users.id,
				username: users.username,
				displayName: users.displayName,
				avatarUrl: users.avatarUrl
			})
			.from(eventComments)
			.innerJoin(users, eq(users.id, eventComments.userId))
			.where(inArray(eventComments.eventId, eventIds))
			.orderBy(eventComments.createdAt, eventComments.id)
	]);
	return { reactions, comments };
}

/** The feed event if `viewerId` may see it (same rules as the feed), for reactions and comments. */
async function feedEvent(db: Db, viewerId: string, eventId: number) {
	const [event] = await db
		.select({ id: activityEvents.id, ownerId: activityEvents.userId })
		.from(activityEvents)
		.innerJoin(users, eq(users.id, activityEvents.userId))
		.innerJoin(
			libraryEntries,
			and(
				eq(libraryEntries.userId, activityEvents.userId),
				eq(libraryEntries.mediaId, activityEvents.mediaId)
			)
		)
		.where(
			and(
				eq(activityEvents.id, eventId),
				visibleTo(viewerId),
				inArray(activityEvents.kind, [...FEED_KINDS]),
				ne(activityEvents.source, 'import')
			)
		);
	return event ?? null;
}

/** Sets (or with null removes) the user's reaction to a feed event they can see (#80). */
export async function react(db: Db, userId: string, eventId: number, emoji: string | null) {
	if (emoji !== null && !REACTIONS.includes(emoji as (typeof REACTIONS)[number])) return false;
	if (!(await feedEvent(db, userId, eventId))) return false;
	if (emoji === null)
		await db
			.delete(eventReactions)
			.where(and(eq(eventReactions.userId, userId), eq(eventReactions.eventId, eventId)));
	else
		await db
			.insert(eventReactions)
			.values({ userId, eventId, emoji })
			.onConflictDoUpdate({
				target: [eventReactions.userId, eventReactions.eventId],
				set: { emoji, createdAt: new Date() }
			});
	return true;
}

/** Adds a comment (trimmed, 1 to COMMENT_MAX characters) to a feed event the user can see. */
export async function addComment(db: Db, userId: string, eventId: number, body: string) {
	const text = body.trim();
	if (!text || text.length > COMMENT_MAX) return false;
	if (!(await feedEvent(db, userId, eventId))) return false;
	await db.insert(eventComments).values({ userId, eventId, body: text });
	return true;
}

/** Deletes a comment: its author, or the owner of the event it is on. */
export async function deleteComment(db: Db, userId: string, commentId: number) {
	const rows = await db
		.delete(eventComments)
		.where(
			and(
				eq(eventComments.id, commentId),
				or(
					eq(eventComments.userId, userId),
					inArray(
						eventComments.eventId,
						db
							.select({ id: activityEvents.id })
							.from(activityEvents)
							.where(eq(activityEvents.userId, userId))
					)
				)
			)
		)
		.returning({ id: eventComments.id });
	return rows.length > 0;
}

/** Feed items ready for the page: labels and dates formatted on the server. */
export const feedView = (items: FeedItem[], locale: Locale, now = new Date()) =>
	items.map((i) => ({
		key: `${i.id}`,
		id: i.id,
		reactions: i.reactions.map(({ emoji, count, mine }) => ({ emoji, count, mine })),
		comments: i.comments.map((c) => ({
			id: c.id,
			username: c.username,
			name: c.displayName || c.username,
			avatarUrl: c.avatarUrl,
			body: c.body,
			when: timeAgo(c.createdAt, locale, now),
			canDelete: c.canDelete
		})),
		username: i.username,
		name: i.displayName || i.username,
		avatarUrl: i.avatarUrl,
		mediaId: i.mediaId,
		title: i.title,
		type: i.type,
		posterUrl: i.posterUrl,
		verb: messages(locale).activityVerb(i.kinds, i.type === 'manga' || i.type === 'book'),
		score: i.score,
		when: timeAgo(i.occurredAt, locale, now)
	}));

/** Members' ratings of a media: count, average (/100) and 10 buckets (0-9, …, 90-100). */
export async function ratingSummary(db: Db, mediaId: number, viewerId: string) {
	const rows = await db
		.select({
			bucket: sql<number>`least(${libraryEntries.score} / 10, 9)::int`,
			count: sql<number>`count(*)::int`,
			sum: sql<number>`sum(${libraryEntries.score})::int`
		})
		.from(libraryEntries)
		.innerJoin(users, eq(users.id, libraryEntries.userId))
		.where(
			and(
				eq(libraryEntries.mediaId, mediaId),
				sql`${libraryEntries.score} IS NOT NULL`,
				visibleTo(viewerId)
			)
		)
		.groupBy(sql`1`);
	const buckets = Array<number>(10).fill(0);
	for (const r of rows) buckets[r.bucket] = r.count;
	const count = rows.reduce((n, r) => n + r.count, 0);
	const average = count ? rows.reduce((n, r) => n + r.sum, 0) / count : null;
	return { count, average, buckets };
}

/**
 * Other members' entries on a media that `viewerId` can see: followed members first, then the
 * most recent. `reviewsOnly` keeps entries with a written review.
 */
export function mediaEntries(
	db: Db,
	mediaId: number,
	viewerId: string,
	opts: { reviewsOnly?: boolean; followedOnly?: boolean; limit?: number } = {}
) {
	const followed = sql<boolean>`exists (select 1 from ${follows} where ${follows.followerId} = ${viewerId} and ${follows.followeeId} = ${users.id})`;
	const likes = sql<number>`(select count(*) from ${reviewLikes} where ${reviewLikes.entryId} = ${libraryEntries.id})::int`;
	return db
		.select({
			...publicUser,
			entryId: libraryEntries.id,
			likes,
			liked: sql<boolean>`exists (select 1 from ${reviewLikes} where ${reviewLikes.entryId} = ${libraryEntries.id} and ${reviewLikes.userId} = ${viewerId})`,
			status: libraryEntries.status,
			score: libraryEntries.score,
			review: libraryEntries.review,
			reviewSpoiler: libraryEntries.reviewSpoiler,
			updatedAt: libraryEntries.updatedAt,
			followed
		})
		.from(libraryEntries)
		.innerJoin(users, eq(users.id, libraryEntries.userId))
		.where(
			and(
				eq(libraryEntries.mediaId, mediaId),
				ne(libraryEntries.userId, viewerId),
				visibleTo(viewerId),
				opts.reviewsOnly ? sql`btrim(coalesce(${libraryEntries.review}, '')) <> ''` : undefined,
				opts.followedOnly ? followed : undefined
			)
		)
		.orderBy(desc(followed), desc(likes), desc(libraryEntries.updatedAt))
		.limit(opts.limit ?? 20);
}

/** Likes (or unlikes) someone else's review that `userId` can see; false otherwise. */
export async function likeReview(db: Db, userId: string, entryId: number, like: boolean) {
	const [entry] = await db
		.select({ id: libraryEntries.id })
		.from(libraryEntries)
		.innerJoin(users, eq(users.id, libraryEntries.userId))
		.where(
			and(
				eq(libraryEntries.id, entryId),
				ne(libraryEntries.userId, userId),
				sql`btrim(coalesce(${libraryEntries.review}, '')) <> ''`,
				visibleTo(userId)
			)
		);
	if (!entry) return false;
	if (like) await db.insert(reviewLikes).values({ userId, entryId }).onConflictDoNothing();
	else
		await db
			.delete(reviewLikes)
			.where(and(eq(reviewLikes.userId, userId), eq(reviewLikes.entryId, entryId)));
	return true;
}

/**
 * Members to follow, for an empty feed (#131): public profiles active lately (outside imports),
 * not the viewer and not followed yet, most active first.
 */
export async function suggestedMembers(db: Db, viewerId: string, limit = 6) {
	const events = sql<number>`count(${activityEvents.id})::int`;
	return db
		.select({
			username: users.username,
			displayName: users.displayName,
			avatarUrl: users.avatarUrl,
			events
		})
		.from(users)
		.innerJoin(activityEvents, eq(activityEvents.userId, users.id))
		.where(
			and(
				ne(users.id, viewerId),
				eq(users.profileVisibility, 'public'),
				ne(activityEvents.source, 'import'),
				gte(activityEvents.occurredAt, sql`now() - interval '30 days'`),
				sql`not exists (select 1 from ${follows} where ${follows.followerId} = ${viewerId}
					and ${follows.followeeId} = ${users.id})`
			)
		)
		.groupBy(users.id)
		.orderBy(desc(events), users.username)
		.limit(limit);
}
