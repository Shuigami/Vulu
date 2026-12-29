// What others did around a member: new followers, comments and reactions on their activity, likes
// on their lists and reviews. Read from those tables themselves, so nothing is written twice and
// what is taken back (a like, a comment) leaves the page too; only "seen up to" is stored
// (`users.social_seen_at`) and the kinds turned off (`notification_settings.social_off`).
// Never e-mailed.
import { eq, sql, type SQL } from 'drizzle-orm';
import type { MediaType } from '../labels';
import { SOCIAL_KINDS, type SocialKind } from '../social-kinds';
import { dayKey } from './calendar';
import type { Db } from './db';
import {
	activityEvents,
	eventComments,
	eventReactions,
	follows,
	libraryEntries,
	listLikes,
	lists,
	media,
	notificationSettings,
	reviewLikes,
	users
} from './db/schema';
import { titleSql } from './titles';

const ROWS = 200;

type Row = {
	kind: SocialKind;
	actorId: string;
	username: string;
	displayName: string | null;
	avatarUrl: string | null;
	at: Date;
	eventId: number | null;
	listId: number | null;
	mediaId: number | null;
	type: MediaType | null;
	/** The work's title, or the list's name. */
	title: string | null;
	/** The comment, or the emoji. */
	text: string | null;
};

export type SocialGroup = Omit<Row, 'actorId' | 'username' | 'displayName' | 'avatarUrl'> & {
	key: string;
	/** Who did it, latest first, each once. */
	actors: Pick<Row, 'username' | 'displayName' | 'avatarUrl'>[];
	unread: boolean;
};

const none = {
	id: sql`null::bigint`,
	type: sql`null::text`,
	text: sql`null::text`
};

/** Every kind but those turned off, as (kind, actor, at, event, list, work, type, title, text). */
function sources(userId: string, off: SocialKind[]) {
	const onEvent = sql`join ${activityEvents} on ${activityEvents.id} = x.event_id
		join ${media} on ${media.id} = ${activityEvents.mediaId}
		where ${activityEvents.userId} = ${userId} and x.user_id <> ${userId}`;
	const work = sql`${media.id}, ${media.type}::text, ${titleSql()}`;
	const all: Record<SocialKind, SQL> = {
		follow: sql`select 'follow', x.follower_id, x.created_at,
			${none.id}, ${none.id}, ${none.id}, ${none.type}, ${none.text}, ${none.text}
			from ${follows} x where x.followee_id = ${userId}`,
		comment: sql`select 'comment', x.user_id, x.created_at, x.event_id, ${none.id}, ${work}, x.body
			from ${eventComments} x ${onEvent}`,
		reaction: sql`select 'reaction', x.user_id, x.created_at, x.event_id, ${none.id}, ${work}, x.emoji
			from ${eventReactions} x ${onEvent}`,
		list_like: sql`select 'list_like', x.user_id, x.created_at, ${none.id}, ${lists.id},
			${none.id}, ${none.type}, ${lists.name}, ${none.text}
			from ${listLikes} x join ${lists} on ${lists.id} = x.list_id
			where ${lists.userId} = ${userId} and x.user_id <> ${userId}`,
		review_like: sql`select 'review_like', x.user_id, x.created_at, ${none.id}, ${none.id}, ${work}, ${none.text}
			from ${reviewLikes} x join ${libraryEntries} on ${libraryEntries.id} = x.entry_id
			join ${media} on ${media.id} = ${libraryEntries.mediaId}
			where ${libraryEntries.userId} = ${userId} and x.user_id <> ${userId}`
	};
	const on = SOCIAL_KINDS.filter((k) => !off.includes(k)).map((k) => all[k]);
	return on.length
		? sql`(${sql.join(on, sql` union all `)})
			as s(kind, actor, at, event_id, list_id, media_id, type, title, text)`
		: null;
}

export async function socialOff(db: Db, userId: string): Promise<SocialKind[]> {
	const [row] = await db
		.select({ off: notificationSettings.socialOff })
		.from(notificationSettings)
		.where(eq(notificationSettings.userId, userId));
	return row?.off ?? [];
}

/** Turns on the kinds given, off the others. */
export async function setSocialKinds(db: Db, userId: string, on: SocialKind[]) {
	const socialOff = SOCIAL_KINDS.filter((k) => !on.includes(k));
	await db
		.insert(notificationSettings)
		.values({ userId, socialOff })
		.onConflictDoUpdate({ target: notificationSettings.userId, set: { socialOff } });
}

/** The bell's figure: what happened since the page was last opened. */
export async function countSocial(db: Db, userId: string): Promise<number> {
	const from = sources(userId, await socialOff(db, userId));
	if (!from) return 0;
	const { rows } = await db.execute<{
		count: number;
	}>(sql`select count(*)::int as count from ${from}
		where s.at > (select ${users.socialSeenAt} from ${users} where ${users.id} = ${userId})`);
	return rows[0].count;
}

/** Latest first; the same thing done to the same target is one line (followers: one per day). */
export async function socialNotifications(db: Db, userId: string): Promise<SocialGroup[]> {
	const from = sources(userId, await socialOff(db, userId));
	if (!from) return [];
	const [me] = await db
		.select({ seenAt: users.socialSeenAt })
		.from(users)
		.where(eq(users.id, userId));
	const { rows } = await db.execute<Record<string, unknown>>(sql`
		select s.kind, s.actor as "actorId", ${users.username} as "username",
			${users.displayName} as "displayName", ${users.avatarUrl} as "avatarUrl", s.at,
			s.event_id as "eventId", s.list_id as "listId", s.media_id as "mediaId", s.type, s.title, s.text
		from ${from} join ${users} on ${users.id} = s.actor
		order by s.at desc limit ${ROWS}`);
	const id = (v: unknown) => (v === null ? null : Number(v));
	const all = rows.map((r) => ({
		...r,
		at: new Date(r.at as string),
		eventId: id(r.eventId),
		listId: id(r.listId),
		mediaId: id(r.mediaId)
	})) as Row[];
	const groups = Map.groupBy(all, (r) =>
		[r.kind, r.eventId ?? r.listId ?? r.mediaId ?? dayKey(r.at)].join(':')
	);
	return [...groups].map(([key, [first, ...others]]) => {
		const { kind, at, eventId, listId, mediaId, type, title, text } = first;
		const actors = new Map<string, SocialGroup['actors'][number]>();
		for (const { username, displayName, avatarUrl } of [first, ...others])
			if (!actors.has(username)) actors.set(username, { username, displayName, avatarUrl });
		return {
			...{ kind, at, eventId, listId, mediaId, type, title, text },
			key,
			actors: [...actors.values()],
			unread: at > me.seenAt
		};
	});
}

/** The page was opened: the bell starts again from `at`. */
export async function markSocialSeen(db: Db, userId: string, at = new Date()) {
	await db.update(users).set({ socialSeenAt: at }).where(eq(users.id, userId));
}
