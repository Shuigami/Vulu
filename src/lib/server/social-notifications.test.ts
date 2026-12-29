import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import {
	activityEvents,
	eventComments,
	eventReactions,
	follows,
	libraryEntries,
	listLikes,
	lists,
	media,
	reviewLikes,
	users
} from './db/schema';
import {
	countSocial,
	markSocialSeen,
	setSocialKinds,
	socialNotifications
} from './social-notifications';

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('social notifications', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('groups what others did, counts what is new, and respects the kinds turned off', async () => {
		const [me, ann, bob] = await db
			.insert(users)
			.values(
				['me', 'ann', 'bob'].map((n) => ({
					email: `social-${n}-${run}@example.com`,
					username: `sn_${n}_${run}`
				}))
			)
			.returning();
		created.users.push(me.id, ann.id, bob.id);
		const [work] = await db
			.insert(media)
			.values({ type: 'movie', title: `Film ${run}` })
			.returning();
		created.media.push(work.id);
		const [entry] = await db
			.insert(libraryEntries)
			.values({ userId: me.id, mediaId: work.id, status: 'completed' })
			.returning();
		const [event] = await db
			.insert(activityEvents)
			.values({ userId: me.id, mediaId: work.id, kind: 'completed' })
			.returning();
		const [list] = await db.insert(lists).values({ userId: me.id, name: 'Best' }).returning();
		expect(await countSocial(db, me.id)).toBe(0);
		// After the account's creation, one minute apart
		const at = (minute: number) => new Date(Date.now() + minute * 60_000);
		await db.insert(follows).values([
			{ followerId: ann.id, followeeId: me.id, createdAt: at(1) },
			{ followerId: me.id, followeeId: bob.id, createdAt: at(1) }
		]);
		await db.insert(eventReactions).values([
			{ userId: ann.id, eventId: event.id, emoji: '🔥', createdAt: at(2) },
			{ userId: bob.id, eventId: event.id, emoji: '👏', createdAt: at(3) }
		]);
		await db.insert(eventComments).values([
			{ userId: bob.id, eventId: event.id, body: 'Great one', createdAt: at(4) },
			{ userId: me.id, eventId: event.id, body: 'Thanks', createdAt: at(5) }
		]);
		await db.insert(listLikes).values({ userId: ann.id, listId: list.id, createdAt: at(6) });
		await db.insert(reviewLikes).values({ userId: ann.id, entryId: entry.id, createdAt: at(7) });

		expect(await countSocial(db, me.id)).toBe(6);
		expect(await countSocial(db, ann.id)).toBe(0);
		const names = (g: { actors: { username: string }[] }) => g.actors.map((a) => a.username);
		const groups = await socialNotifications(db, me.id);
		expect(groups.map((g) => g.kind)).toEqual([
			'review_like',
			'list_like',
			'comment',
			'reaction',
			'follow'
		]);
		expect(groups[2]).toMatchObject({ text: 'Great one', title: `Film ${run}`, unread: true });
		expect(groups[1]).toMatchObject({ title: 'Best', listId: list.id });
		expect(names(groups[3])).toEqual([bob.username, ann.username]);

		await markSocialSeen(db, me.id, at(5));
		expect(await countSocial(db, me.id)).toBe(2);
		expect((await socialNotifications(db, me.id)).map((g) => g.unread)).toEqual([
			true,
			true,
			false,
			false,
			false
		]);
		await setSocialKinds(db, me.id, ['follow', 'comment', 'reaction', 'review_like']);
		expect(await countSocial(db, me.id)).toBe(1);
		await setSocialKinds(db, me.id, []);
		expect(await socialNotifications(db, me.id)).toEqual([]);
	});
});
