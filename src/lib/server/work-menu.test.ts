import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { activityEvents, libraryEntries, media, mediaExternalIds, users } from './db/schema';
import { catalogueId, menuEntry, muteWork, setWorkStatus } from './work-menu';

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('long press menu on any work (#151)', () => {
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

	it('finds a provider result imported since its card was drawn', async () => {
		const { show } = await setup();
		const externalId = `tv/${run}`;
		const at = (q: string) => catalogueId(db, new URLSearchParams(q));
		expect(await at(`provider=tmdb&externalId=${externalId}`)).toBeNull();
		await db.insert(mediaExternalIds).values({ mediaId: show, provider: 'tmdb', externalId });
		expect(await at(`provider=tmdb&externalId=${externalId}`)).toBe(show);
		expect(await at(`provider=anilist&externalId=${externalId}`)).toBeNull();
		expect(await at(`media=${show}`)).toBe(show);
		expect(await at('provider=nope&externalId=1')).toBeNull();
	});

	let n = 0;
	async function setup() {
		const id = `${run}${n++}`;
		const [u] = await db
			.insert(users)
			.values({ email: `wm-${id}@test.vulu`, username: `wm_${id}` })
			.returning({ id: users.id });
		created.users.push(u.id);
		const works = await db
			.insert(media)
			.values([
				{ type: 'tv', title: `Menu show ${id}`, totalUnits: 10 },
				{ type: 'book', title: `Menu book ${id}`, totalUnits: 300 }
			])
			.returning({ id: media.id });
		created.media.push(...works.map((w) => w.id));
		return { userId: u.id, show: works[0].id, book: works[1].id };
	}

	it('reads, changes and adds entries through the library rules', async () => {
		const { userId, show, book } = await setup();
		await db.insert(libraryEntries).values({
			userId,
			mediaId: show,
			status: 'in_progress',
			progress: 4,
			totalUnitsOverride: 12
		});

		expect(await menuEntry(db, userId, book)).toBeNull();
		expect(await menuEntry(db, userId, show)).toMatchObject({
			status: 'in_progress',
			type: 'tv',
			progress: 4,
			totalUnits: 12,
			notInterested: false
		});

		// Completed from the menu: the progress is filled, a rating can be asked
		const done = await setWorkStatus(db, userId, show, 'completed');
		expect(done).toMatchObject({ completed: true, added: false, progress: 12, score: null });

		// Not in the library: added, then started (start date set by the rules)
		const added = await setWorkStatus(db, userId, book, 'in_progress');
		expect(added).toMatchObject({ completed: false, added: true, mediaId: book });
		const entry = await menuEntry(db, userId, book);
		expect(entry?.status).toBe('in_progress');
		const [row] = await db
			.select({ startedOn: libraryEntries.startedOn })
			.from(libraryEntries)
			.where(eq(libraryEntries.id, entry!.id));
		expect(row.startedOn).not.toBeNull();
		const events = await db
			.select({ kind: activityEvents.kind })
			.from(activityEvents)
			.where(and(eq(activityEvents.userId, userId), eq(activityEvents.mediaId, book)));
		expect(events.map((e) => e.kind)).toContain('started');

		expect(await setWorkStatus(db, userId, 999_999_999, 'planned')).toBeNull();
	});

	it('assumes when a work marked seen from the search was: long ago, or today', async () => {
		const { userId, show, book } = await setup();
		const today = new Date().toISOString().slice(0, 10);
		// Several episodes at once were not all seen today, whenever the show came out
		await db.update(media).set({ startDate: today }).where(eq(media.id, show));
		expect(await setWorkStatus(db, userId, show, 'completed', 'guess')).toMatchObject({
			progress: 10,
			date: { completedOn: null, completedPrecision: 'unknown' }
		});
		const events = await db
			.select({ precision: activityEvents.precision })
			.from(activityEvents)
			.where(and(eq(activityEvents.userId, userId), eq(activityEvents.mediaId, show)));
		expect(events.every((e) => e.precision === 'unknown')).toBe(true);

		await db.update(media).set({ startDate: today }).where(eq(media.id, book));
		expect(await setWorkStatus(db, userId, book, 'completed', 'guess')).toMatchObject({
			date: { completedOn: today, completedPrecision: 'day' }
		});
		const old = await setup();
		await db.update(media).set({ startDate: '2010-07-21' }).where(eq(media.id, old.book));
		expect(await setWorkStatus(db, old.userId, old.book, 'completed', 'guess')).toMatchObject({
			date: { completedOn: null, completedPrecision: 'unknown' }
		});
	});

	it('mutes and unmutes a work in the library only', async () => {
		const { userId, show, book } = await setup();
		await setWorkStatus(db, userId, show, 'planned');
		expect(await muteWork(db, userId, show, true)).toBe(true);
		expect((await menuEntry(db, userId, show))?.notInterested).toBe(true);
		expect(await muteWork(db, userId, show, false)).toBe(true);
		expect((await menuEntry(db, userId, show))?.notInterested).toBe(false);
		expect(await muteWork(db, userId, book, true)).toBe(false);
	});
});
