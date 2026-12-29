import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { episodes, libraryEntries, media, users } from './db/schema';
import { calendarFeed, calendarToken, fold, setCalendarToken } from './ical';

describe('fold', () => {
	it('cuts lines at 75 bytes without breaking a character', () => {
		const line = `SUMMARY:${'é'.repeat(60)}`;
		const lines = fold(line).split('\r\n');
		expect(lines.every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
		expect(lines.map((l, i) => (i ? l.slice(1) : l)).join('')).toBe(line);
		expect(fold('short')).toBe('short');
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('the calendar feed', () => {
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

	it('lists followed releases behind a token that can be replaced or removed', async () => {
		const [user] = await db
			.insert(users)
			.values({ email: `ical-${run}@example.com`, username: `ical_${run}`, locale: 'fr' })
			.returning();
		created.users.push(user.id);
		const works = await db
			.insert(media)
			.values([
				{ type: 'anime', title: `Show; one, ${run}`, runtimeMinutes: 24 },
				{ type: 'movie', title: `Film ${run}`, startDate: '2031-06-12' },
				{ type: 'movie', title: `Dropped ${run}`, startDate: '2031-06-12' }
			])
			.returning();
		created.media.push(...works.map((w) => w.id));
		const [show, film, dropped] = works.map((w) => w.id);
		await db
			.insert(episodes)
			.values([
				{ mediaId: show, number: 1, title: 'Spoiler', airDate: new Date('2031-06-10T16:00:00Z') }
			]);
		await db.insert(libraryEntries).values([
			{ userId: user.id, mediaId: show, status: 'in_progress' },
			{ userId: user.id, mediaId: film, status: 'planned' },
			{ userId: user.id, mediaId: dropped, status: 'dropped' }
		]);
		const now = new Date('2031-06-01T08:00:00Z');
		const token = (await setCalendarToken(db, user.id, true))!;
		expect(await calendarToken(db, user.id)).toBe(token);
		const feed = (await calendarFeed(db, token, 'https://vulu.test', now))!;
		const lines = feed.split('\r\n');
		expect(lines[0]).toBe('BEGIN:VCALENDAR');
		expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(2);
		expect(lines).toContain('DTSTART:20310610T160000Z');
		expect(lines).toContain('DTEND:20310610T162400Z');
		expect(lines).toContain(`SUMMARY:Show\\; one\\, ${run} · Ép. 1`);
		expect(lines).toContain(`DESCRIPTION:Spoiler\\nhttps://vulu.test/media/${show}`);
		// Only the date is known: all day
		expect(lines).toContain('DTSTART;VALUE=DATE:20310612');
		expect(lines).toContain('DTEND;VALUE=DATE:20310613');

		await db
			.update(users)
			.set({ spoilers: 'titles' })
			.where(inArray(users.id, [user.id]));
		expect(await calendarFeed(db, token, '', now)).not.toContain('Spoiler');
		const next = await setCalendarToken(db, user.id, true);
		expect(await calendarFeed(db, token, '', now)).toBeNull();
		expect(await calendarFeed(db, next!, '', now)).toContain('VCALENDAR');
		await setCalendarToken(db, user.id, false);
		expect(await calendarFeed(db, next!, '', now)).toBeNull();
	});
});
