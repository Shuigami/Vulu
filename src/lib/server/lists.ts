// Custom lists (lists, list_items). A list is seen by its owner, or by anyone when it is
// public and its owner's profile is not private. Every change checks ownership.
import { titleSql } from './titles';
import { and, asc, desc, eq, gt, isNotNull, lt, max, ne, or, sql } from 'drizzle-orm';
import { messages, type Locale } from '../i18n';
import type { Db } from './db';
import { libraryEntries, listItems, listLikes, lists, media, users } from './db/schema';
import { entryPosterSql } from './library';

export const LIST_NAME_MAX = 80;
export const LIST_DESCRIPTION_MAX = 500;

export type ListInput = {
	name: string;
	description: string;
	isPublic: boolean;
	isRanked?: boolean;
};

const visibleList = (viewerId: string) =>
	or(
		eq(lists.userId, viewerId),
		and(eq(lists.visibility, 'public'), ne(users.profileVisibility, 'private'))
	);

/** Trimmed fields, or an error message in `locale`. */
export function parseListInput(form: FormData, locale: Locale): ListInput | string {
	const m = messages(locale).lists;
	const name = String(form.get('name') ?? '').trim();
	const description = String(form.get('description') ?? '').trim();
	if (!name) return m.nameRequired;
	if (name.length > LIST_NAME_MAX) return m.nameTooLong(LIST_NAME_MAX);
	if (description.length > LIST_DESCRIPTION_MAX) return m.descriptionTooLong(LIST_DESCRIPTION_MAX);
	return {
		name,
		description,
		isPublic: form.get('public') === 'on',
		isRanked: form.get('ranked') === 'on'
	};
}

export async function createList(db: Db, userId: string, input: ListInput) {
	const [row] = await db
		.insert(lists)
		.values({
			userId,
			name: input.name,
			description: input.description || null,
			visibility: input.isPublic ? 'public' : 'private',
			isRanked: input.isRanked ?? false
		})
		.returning({ id: lists.id });
	return row.id;
}

/**
 * A private copy of a list the user can see (#82), items in the same order; the new list's id, or
 * null when the list is not visible to them.
 */
export async function copyList(db: Db, userId: string, listId: number) {
	const [source] = await db
		.select({ name: lists.name, description: lists.description, isRanked: lists.isRanked })
		.from(lists)
		.innerJoin(users, eq(users.id, lists.userId))
		.where(and(eq(lists.id, listId), visibleList(userId)));
	if (!source) return null;
	return db.transaction(async (tx) => {
		const [copy] = await tx
			.insert(lists)
			.values({ userId, ...source })
			.returning({ id: lists.id });
		await tx.execute(
			sql`insert into ${listItems} (list_id, media_id, position)
				select ${copy.id}, media_id, position from ${listItems} where list_id = ${listId}`
		);
		return copy.id;
	});
}

/** false when the list does not exist or belongs to someone else. */
export async function updateList(db: Db, userId: string, listId: number, input: ListInput) {
	const rows = await db
		.update(lists)
		.set({
			name: input.name,
			description: input.description || null,
			visibility: input.isPublic ? 'public' : 'private',
			isRanked: input.isRanked ?? false
		})
		.where(and(eq(lists.id, listId), eq(lists.userId, userId)))
		.returning({ id: lists.id });
	return rows.length > 0;
}

export async function deleteList(db: Db, userId: string, listId: number) {
	const rows = await db
		.delete(lists)
		.where(and(eq(lists.id, listId), eq(lists.userId, userId)))
		.returning({ id: lists.id });
	return rows.length > 0;
}

const owns = async (db: Db, userId: string, listId: number) =>
	(await db.$count(lists, and(eq(lists.id, listId), eq(lists.userId, userId)))) > 0;

/** Appends the work at the end of the list; adding it twice changes nothing. */
export async function addToList(db: Db, userId: string, listId: number, mediaId: number) {
	if (!(await owns(db, userId, listId))) return false;
	await db.transaction(async (tx) => {
		const [last] = await tx
			.select({ position: max(listItems.position) })
			.from(listItems)
			.where(eq(listItems.listId, listId));
		await tx
			.insert(listItems)
			.values({ listId, mediaId, position: (last?.position ?? 0) + 1 })
			.onConflictDoNothing();
		await tx.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, listId));
	});
	return true;
}

export async function removeFromList(db: Db, userId: string, listId: number, mediaId: number) {
	if (!(await owns(db, userId, listId))) return false;
	await db
		.delete(listItems)
		.where(and(eq(listItems.listId, listId), eq(listItems.mediaId, mediaId)));
	return true;
}

/**
 * Swaps the work with its neighbour in list order (ranked lists, #78): `up` moves it one rank
 * closer to the top. false when the list is not the user's; true (no-op) at either end.
 */
export async function moveInList(
	db: Db,
	userId: string,
	listId: number,
	mediaId: number,
	up: boolean
) {
	if (!(await owns(db, userId, listId))) return false;
	await db.transaction(async (tx) => {
		const [item] = await tx
			.select({ position: listItems.position })
			.from(listItems)
			.where(and(eq(listItems.listId, listId), eq(listItems.mediaId, mediaId)))
			.for('update');
		if (!item) return;
		const [next] = await tx
			.select({ mediaId: listItems.mediaId, position: listItems.position })
			.from(listItems)
			.where(
				and(
					eq(listItems.listId, listId),
					up ? lt(listItems.position, item.position) : gt(listItems.position, item.position)
				)
			)
			.orderBy(up ? desc(listItems.position) : asc(listItems.position))
			.limit(1)
			.for('update');
		if (!next) return;
		const at = (id: number, position: number) =>
			tx
				.update(listItems)
				.set({ position })
				.where(and(eq(listItems.listId, listId), eq(listItems.mediaId, id)));
		await at(mediaId, next.position);
		await at(next.mediaId, item.position);
		await tx.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, listId));
	});
	return true;
}

/** Puts the work at `rank` (from 1; past the end is last), the others closing up behind it. */
export async function placeInList(
	db: Db,
	userId: string,
	listId: number,
	mediaId: number,
	rank: number
) {
	if (!(await owns(db, userId, listId))) return false;
	return db.transaction(async (tx) => {
		const rows = await tx
			.select({ mediaId: listItems.mediaId })
			.from(listItems)
			.where(eq(listItems.listId, listId))
			.orderBy(asc(listItems.position), asc(listItems.mediaId))
			.for('update');
		const ids = rows.map((r) => r.mediaId).filter((id) => id !== mediaId);
		if (ids.length === rows.length) return false;
		ids.splice(Math.max(0, rank - 1), 0, mediaId);
		await tx.execute(sql`update ${listItems} set position = o.n
			from unnest(${sql.param(ids)}::bigint[]) with ordinality as o(id, n)
			where ${listItems.listId} = ${listId} and ${listItems.mediaId} = o.id`);
		await tx.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, listId));
		return true;
	});
}

const likeCount = sql<number>`(select count(*)::int from ${listLikes} where ${listLikes.listId} = ${lists.id})`;
const cardFields = {
	id: lists.id,
	name: lists.name,
	description: lists.description,
	visibility: lists.visibility,
	isRanked: lists.isRanked,
	count: sql<number>`(select count(*)::int from ${listItems} where ${listItems.listId} = ${lists.id})`,
	posters: sql<string[]>`array(select m.poster_url from ${listItems} li
		join ${media} m on m.id = li.media_id
		where li.list_id = ${lists.id} and m.poster_url is not null
		order by li.position limit 4)`
};

/** Likes (or unlikes) someone else's list that `userId` can see (#83); false otherwise. */
export async function likeList(db: Db, userId: string, listId: number, like: boolean) {
	const [list] = await db
		.select({ id: lists.id })
		.from(lists)
		.innerJoin(users, eq(users.id, lists.userId))
		.where(and(eq(lists.id, listId), ne(lists.userId, userId), visibleList(userId)));
	if (!list) return false;
	if (like) await db.insert(listLikes).values({ userId, listId }).onConflictDoNothing();
	else
		await db
			.delete(listLikes)
			.where(and(eq(listLikes.userId, userId), eq(listLikes.listId, listId)));
	return true;
}

/** Public lists with the most likes (home page, #83): liked at least once, then the latest. */
export function popularLists(db: Db, limit = 6) {
	return db
		.select({
			...cardFields,
			username: users.username,
			displayName: users.displayName,
			likes: likeCount
		})
		.from(lists)
		.innerJoin(users, eq(users.id, lists.userId))
		.where(
			and(
				eq(lists.visibility, 'public'),
				ne(users.profileVisibility, 'private'),
				sql`exists (select 1 from ${listLikes} where ${listLikes.listId} = ${lists.id})`
			)
		)
		.orderBy(desc(likeCount), desc(lists.updatedAt))
		.limit(limit);
}

/** The latest public lists with works in them (signed-out lists page, #182). */
export function recentLists(db: Db, limit = 12) {
	return db
		.select({ ...cardFields, username: users.username, displayName: users.displayName })
		.from(lists)
		.innerJoin(users, eq(users.id, lists.userId))
		.where(
			and(
				eq(lists.visibility, 'public'),
				ne(users.profileVisibility, 'private'),
				sql`exists (select 1 from ${listItems} where ${listItems.listId} = ${lists.id})`
			)
		)
		.orderBy(desc(lists.updatedAt), desc(lists.id))
		.limit(limit);
}

/** Lists of `ownerId` that `viewerId` may see, most recently changed first, with a few covers. */
export async function listsOf(db: Db, ownerId: string, viewerId: string) {
	return db
		.select(cardFields)
		.from(lists)
		.innerJoin(users, eq(users.id, lists.userId))
		.where(and(eq(lists.userId, ownerId), visibleList(viewerId)))
		.orderBy(desc(lists.updatedAt), desc(lists.id));
}

export const LIST_SORTS = ['position', 'recent', 'title', 'year', 'score'] as const;
export type ListSort = (typeof LIST_SORTS)[number];

const itemOrder = {
	position: [sql`${listItems.position}`],
	recent: [sql`${listItems.position} desc`],
	// A getter: the title is the request's language (#180), read when the query is built
	get title() {
		return [sql`lower(${titleSql()})`];
	},
	year: [sql`${media.startDate} desc nulls last`],
	score: [sql`${libraryEntries.score} desc nulls last`]
} satisfies Record<ListSort, unknown[]>;

/**
 * One list with its owner and works, or null when missing or hidden from the viewer.
 * `score` is the viewer's own score, so a list never reveals its owner's private entries.
 */
export async function getList(
	db: Db,
	listId: number,
	viewerId: string,
	sort: ListSort = 'position'
) {
	const [list] = await db
		.select({
			id: lists.id,
			name: lists.name,
			description: lists.description,
			visibility: lists.visibility,
			isRanked: lists.isRanked,
			ownerId: users.id,
			username: users.username,
			displayName: users.displayName,
			likes: likeCount,
			liked: sql<boolean>`exists (select 1 from ${listLikes} where ${listLikes.listId} = ${lists.id} and ${listLikes.userId} = ${viewerId})`
		})
		.from(lists)
		.innerJoin(users, eq(users.id, lists.userId))
		.where(and(eq(lists.id, listId), visibleList(viewerId)));
	if (!list) return null;
	const items = await db
		.select({
			mediaId: media.id,
			type: media.type,
			title: titleSql(),
			// The viewer's own cover of a book they have (their photo, their edition)
			posterUrl: entryPosterSql,
			year: sql<number | null>`extract(year from ${media.startDate})::int`,
			score: libraryEntries.score
		})
		.from(listItems)
		.innerJoin(media, eq(media.id, listItems.mediaId))
		.leftJoin(
			libraryEntries,
			and(eq(libraryEntries.mediaId, media.id), eq(libraryEntries.userId, viewerId))
		)
		.where(eq(listItems.listId, listId))
		.orderBy(...itemOrder[sort], asc(listItems.position));
	return { ...list, isOwner: list.ownerId === viewerId, items };
}

/** The user's lists with whether each one holds the work, for the work page. */
export function listsForMedia(db: Db, userId: string, mediaId: number) {
	return db
		.select({
			id: lists.id,
			name: lists.name,
			has: sql<boolean>`exists (select 1 from ${listItems} where ${listItems.listId} = ${lists.id} and ${listItems.mediaId} = ${mediaId})`
		})
		.from(lists)
		.where(eq(lists.userId, userId))
		.orderBy(asc(lists.name));
}

/** The member's lists, last changed first, and whether each has the work (none without one). */
export function recentListsFor(db: Db, userId: string, mediaId: number | null) {
	return db
		.select({
			id: lists.id,
			name: lists.name,
			has: mediaId
				? sql<boolean>`exists (select 1 from ${listItems} where ${listItems.listId} = ${lists.id} and ${listItems.mediaId} = ${mediaId})`
				: sql<boolean>`false`
		})
		.from(lists)
		.where(eq(lists.userId, userId))
		.orderBy(desc(lists.updatedAt), desc(lists.id));
}

/**
 * Works of the member's library to start an empty list with: the best rated and the last touched,
 * one of each in turn. Dropped works are left out.
 */
export async function listStarters(db: Db, userId: string, limit = 12) {
	const works = (scored: boolean) =>
		db
			.select({
				mediaId: media.id,
				title: titleSql(),
				type: media.type,
				posterUrl: entryPosterSql
			})
			.from(libraryEntries)
			.innerJoin(media, eq(media.id, libraryEntries.mediaId))
			.where(
				and(
					eq(libraryEntries.userId, userId),
					ne(libraryEntries.status, 'dropped'),
					scored ? isNotNull(libraryEntries.score) : undefined
				)
			)
			.orderBy(...(scored ? [desc(libraryEntries.score)] : []), desc(libraryEntries.updatedAt))
			.limit(limit);
	const [best, latest] = await Promise.all([works(true), works(false)]);
	const turns = Array.from({ length: limit }, (_, i) => [best[i], latest[i]]).flat();
	return [...new Map(turns.filter(Boolean).map((w) => [w.mediaId, w])).values()].slice(0, limit);
}
