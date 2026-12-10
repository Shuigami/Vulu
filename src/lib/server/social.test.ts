import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { timeAgo } from './calendar';
import { createDb } from './db';
import { activityEvents, media, users } from './db/schema';
import { addToLibrary, updateEntry } from './library';
import {
	addComment,
	deleteComment,
	feed,
	follow,
	followList,
	likeReview,
	mediaEntries,
	orderFavorites,
	nowInProgress,
	profileByUsername,
	ratingSummary,
	react,
	searchUsers,
	suggestedMembers,
	unfollow
} from './social';

describe('timeAgo', () => {
	const now = new Date('2026-11-09T15:00:00Z');
	it('is relative for recent dates, then a short date', () => {
		expect(timeAgo(new Date('2026-11-09T14:59:30Z'), 'fr', now)).toBe('à l’instant');
		expect(timeAgo(new Date('2026-11-09T12:00:00Z'), 'fr', now)).toBe('il y a 3 h');
		expect(timeAgo(new Date('2026-11-08T08:00:00Z'), 'fr', now)).toBe('hier');
		expect(timeAgo(new Date('2026-11-05T08:00:00Z'), 'fr', now)).toBe('il y a 4 j');
		expect(timeAgo(new Date('2026-10-01T08:00:00Z'), 'fr', now)).toBe('1 oct.');
		expect(timeAgo(new Date('2026-11-09T14:59:30Z'), 'en', now)).toBe('just now');
		expect(timeAgo(new Date('2026-10-01T08:00:00Z'), 'en', now)).toBe('1 Oct');
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('follows and feed', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const created = { users: [] as string[], media: [] as number[] };

	async function user(name: string, profileVisibility: 'public' | 'private' = 'public') {
		const username = `soc_${run}_${name}`;
		const [u] = await db
			.insert(users)
			.values({ email: `${username}@test.vulu`, username, profileVisibility })
			.returning({ id: users.id });
		created.users.push(u.id);
		return { id: u.id, username };
	}
	async function movie(title: string) {
		const [m] = await db
			.insert(media)
			.values({ type: 'movie', title: `${title} ${run}`, runtimeMinutes: 100 })
			.returning({ id: media.id });
		created.media.push(m.id);
		return m.id;
	}
	async function watch(userId: string, mediaId: number, extra = {}) {
		const entryId = await addToLibrary(db, userId, mediaId);
		await updateEntry(db, userId, entryId, { status: 'completed', score: 80, ...extra });
		return entryId;
	}

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.$client.end();
	});

	it('suggests active public members not followed yet (#131)', async () => {
		const [me, busy, calm, hidden, known] = [
			await user('sme'),
			await user('sbusy'),
			await user('scalm'),
			await user('shid', 'private'),
			await user('sknown')
		];
		const [a, b] = [await movie('Sug A'), await movie('Sug B')];
		for (const u of [busy, hidden, known]) await watch(u.id, a);
		await watch(busy.id, b);
		await watch(calm.id, a, { status: 'completed' });
		// Imported only: not "active"
		const entry = await addToLibrary(db, calm.id, b);
		await updateEntry(db, calm.id, entry, { status: 'completed' }, { source: 'import' });
		await follow(db, me.id, known.username);

		const ours = (await suggestedMembers(db, me.id, 10_000))
			.map((u) => u.username)
			.filter((n) => n.includes(run));
		expect(ours).toEqual([busy.username, calm.username]);
	});

	it('orders favorites as chosen, new favorites first', async () => {
		const [me, other] = [await user('fav'), await user('fav2')];
		const [a, b, c] = [await movie('Fav A'), await movie('Fav B'), await movie('Fav C')];
		for (const id of [a, b]) await watch(me.id, id, { isFavorite: true });
		await watch(other.id, c, { isFavorite: true });
		const order = async () =>
			(await profileByUsername(db, me.username, me.id))!.favorites.map((f) => f.mediaId);
		expect(await order()).toEqual([b, a]);

		// Someone else's favorite and duplicates are dropped
		await orderFavorites(db, me.id, [a, c, b, a]);
		expect(await order()).toEqual([a, b]);
		const [row] = await db
			.select({ order: users.favoriteOrder })
			.from(users)
			.where(eq(users.id, me.id));
		expect(row.order).toEqual([a, b]);

		await watch(me.id, c, { isFavorite: true });
		expect(await order()).toEqual([c, a, b]);
	});

	it('follows once, refuses oneself and private profiles, and unfollows', async () => {
		const [me, bob, hidden] = [await user('me'), await user('bob'), await user('hid', 'private')];
		expect(await follow(db, me.id, bob.username)).toBe(true);
		expect(await follow(db, me.id, bob.username)).toBe(true);
		expect(await follow(db, me.id, me.username)).toBe(false);
		expect(await follow(db, me.id, hidden.username)).toBe(false);

		const profile = await profileByUsername(db, bob.username, me.id);
		expect(profile).toMatchObject({ followers: 1, following: 0, isFollowing: true });
		expect((await followList(db, me.id, 'following')).map((u) => u.username)).toEqual([
			bob.username
		]);
		expect(await profileByUsername(db, hidden.username, me.id)).toBeNull();
		expect(await profileByUsername(db, hidden.username, hidden.id)).not.toBeNull();

		await unfollow(db, me.id, bob.username);
		expect((await profileByUsername(db, bob.username, me.id))?.isFollowing).toBe(false);
	});

	it('shows followed activity, merged per change, without private entries or imports', async () => {
		const [me, ann, eve] = [await user('me2'), await user('ann'), await user('eve')];
		await follow(db, me.id, ann.username);
		await follow(db, me.id, eve.username);
		const [a, b, c] = [await movie('A'), await movie('B'), await movie('C')];

		await watch(ann.id, a);
		await watch(ann.id, b, { isPrivate: true });
		const imported = await addToLibrary(db, eve.id, c);
		await updateEntry(db, eve.id, imported, { status: 'completed' }, { source: 'import' });

		const { items, next } = await feed(db, { viewerId: me.id });
		expect(next).toBeNull();
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ username: ann.username, mediaId: a, score: 80 });
		expect(items[0].kinds.toSorted()).toEqual(['completed', 'rated']);

		// Ann still sees her private entry on her own profile
		expect(await feed(db, { viewerId: ann.id, userId: ann.id })).toMatchObject({
			items: [{ mediaId: b }, { mediaId: a }]
		});

		await db.update(users).set({ profileVisibility: 'private' }).where(eq(users.id, ann.id));
		expect((await feed(db, { viewerId: me.id })).items).toEqual([]);
	});

	it('shows in-progress works for the now widget, never private ones', async () => {
		const anon = '00000000-0000-0000-0000-000000000000';
		const w = await user('nowpub');
		const hid = await user('nowhid', 'private');
		const [shown, hidden, done] = [
			await movie('Now A'),
			await movie('Now B'),
			await movie('Now C')
		];
		for (const [id, extra] of [
			[shown, {}],
			[hidden, { isPrivate: true }]
		] as const)
			await updateEntry(db, w.id, await addToLibrary(db, w.id, id), {
				status: 'in_progress',
				...extra
			});
		await watch(w.id, done);
		expect((await nowInProgress(db, w.username, anon))?.items).toMatchObject([
			{ title: `Now A ${run}`, type: 'movie' }
		]);
		expect(await nowInProgress(db, hid.username, anon)).toBeNull();
		expect(await nowInProgress(db, `missing_${run}`, anon)).toBeNull();
	});

	it('reacts and comments on visible feed events only', async () => {
		const [me, kim, hid] = [await user('rme'), await user('kim'), await user('rhid', 'private')];
		await follow(db, me.id, kim.username);
		await watch(kim.id, await movie('R'));
		await watch(hid.id, await movie('H'));
		const [{ id: eventId }] = (await feed(db, { viewerId: me.id })).items;
		const [{ id: hidden }] = (await feed(db, { viewerId: hid.id, userId: hid.id })).items;

		expect(await react(db, me.id, eventId, '🔥')).toBe(true);
		expect(await react(db, me.id, eventId, '❤️')).toBe(true); // replaces the first
		expect(await react(db, kim.id, eventId, '❤️')).toBe(true);
		expect(await react(db, me.id, eventId, 'x')).toBe(false);
		expect(await react(db, me.id, hidden, '❤️')).toBe(false);
		expect(await addComment(db, me.id, eventId, '  Bien vu  ')).toBe(true);
		expect(await addComment(db, me.id, eventId, '   ')).toBe(false);
		expect(await addComment(db, me.id, eventId, 'x'.repeat(501))).toBe(false);
		expect(await addComment(db, me.id, hidden, 'Coucou')).toBe(false);

		const [item] = (await feed(db, { viewerId: me.id })).items;
		expect(item.reactions).toEqual([{ eventId, emoji: '❤️', count: 2, mine: true }]);
		expect(item.comments).toMatchObject([
			{ body: 'Bien vu', username: me.username, canDelete: true }
		]);
		// The event's owner may delete it too, a third member may not
		const other = await user('roth');
		expect(await deleteComment(db, other.id, item.comments[0].id)).toBe(false);
		expect(await deleteComment(db, kim.id, item.comments[0].id)).toBe(true);
		await react(db, me.id, eventId, null);
		expect((await feed(db, { viewerId: me.id })).items[0]).toMatchObject({
			reactions: [{ count: 1, mine: false }],
			comments: []
		});
	});

	it('pages without splitting a change', async () => {
		const [me, joe] = [await user('me3'), await user('joe')];
		await follow(db, me.id, joe.username);
		for (const t of ['P1', 'P2', 'P3']) await watch(joe.id, await movie(t));

		// limit 3 cuts the second change (2 events each): it moves to the next page whole
		const first = await feed(db, { viewerId: me.id, limit: 3 });
		expect(first.items).toHaveLength(1);
		const second = await feed(db, { viewerId: me.id, limit: 3, before: first.next! });
		expect(second.items.map((i) => i.kinds.toSorted())).toEqual([['completed', 'rated']]);
		const third = await feed(db, { viewerId: me.id, limit: 3, before: second.next! });
		expect(third.items).toHaveLength(1);
		expect(third.next).toBeNull();

		const events = await db.$count(activityEvents, eq(activityEvents.userId, joe.id));
		expect(events).toBe(6);
	});

	it('finds public members by prefix', async () => {
		const zed = await user('zed');
		await user('zoe', 'private');
		expect((await searchUsers(db, `soc_${run}_z`)).map((u) => u.username)).toEqual([zed.username]);
		expect(await searchUsers(db, '%')).not.toContainEqual(expect.objectContaining({ id: zed.id }));
	});

	it('summarises visible ratings and lists reviews, followed members first', async () => {
		const [me, a, b, c] = [await user('me4'), await user('ra'), await user('rb'), await user('rc')];
		const film = await movie('R');
		await watch(me.id, film, { score: 40 });
		await watch(a.id, film, { score: 100, review: 'Chef-d’œuvre.', reviewSpoiler: true });
		await watch(b.id, film, { score: 0, review: '  ' });
		await watch(c.id, film, { score: 85, review: 'Très bien.', isPrivate: true });
		await follow(db, me.id, b.username);

		const summary = await ratingSummary(db, film, me.id);
		expect(summary.count).toBe(3);
		expect(summary.average).toBeCloseTo(140 / 3);
		expect(summary.buckets).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

		const others = await mediaEntries(db, film, me.id);
		expect(others.map((e) => [e.username, e.followed])).toEqual([
			[b.username, true],
			[a.username, false]
		]);
		const reviews = await mediaEntries(db, film, me.id, { reviewsOnly: true });
		expect(reviews.map((e) => [e.review, e.reviewSpoiler])).toEqual([['Chef-d’œuvre.', true]]);
		expect(await mediaEntries(db, film, me.id, { followedOnly: true })).toHaveLength(1);

		// Likes: only someone else's visible, non-blank review
		const [review] = reviews;
		expect(await likeReview(db, me.id, review.entryId, true)).toBe(true);
		expect(await likeReview(db, me.id, review.entryId, true)).toBe(true);
		expect(await mediaEntries(db, film, me.id, { reviewsOnly: true })).toMatchObject([
			{ likes: 1, liked: true }
		]);
		expect(await likeReview(db, a.id, review.entryId, true)).toBe(false);
		const [blank] = await mediaEntries(db, film, me.id, { followedOnly: true });
		expect(await likeReview(db, me.id, blank.entryId, true)).toBe(false);
		await likeReview(db, me.id, review.entryId, false);
		expect((await mediaEntries(db, film, me.id, { reviewsOnly: true }))[0].likes).toBe(0);
	});
});
