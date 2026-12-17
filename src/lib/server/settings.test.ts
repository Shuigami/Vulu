import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from './db';
import { users } from './db/schema';
import { deleteAccount, deviceOf, pushService, setPreferences } from './settings';

describe('settings helpers (#186)', () => {
	it('names a device from its user agent', () => {
		expect(
			deviceOf(
				'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'
			)
		).toBe('Edge · Windows');
		expect(
			deviceOf(
				'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
			)
		).toBe('Safari · iPhone');
		expect(deviceOf('curl/8.0')).toBeNull();
		expect(deviceOf(null)).toBeNull();
	});

	it('names the push service', () => {
		expect(pushService('https://web.push.apple.com/abc')).toBe('apple');
		expect(pushService('https://fcm.googleapis.com/fcm/send/x')).toBe('google');
		expect(pushService('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe('mozilla');
		expect(pushService('not a url')).toBeNull();
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('preferences and account in the database (#186)', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = Date.now().toString(36);
	const ids: string[] = [];
	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, ids));
		await db.$client.end();
	});
	const form = (fields: Record<string, string>) => {
		const f = new FormData();
		for (const [k, v] of Object.entries(fields)) f.set(k, v);
		return f;
	};

	it('saves only the choices posted, refuses invalid ones', async () => {
		const [{ id }] = await db
			.insert(users)
			.values({ email: `set-${run}@test.vulu`, username: `set_${run}` })
			.returning({ id: users.id });
		ids.push(id);
		const read = async () =>
			(
				await db
					.select({
						scale: users.ratingScale,
						spoilers: users.spoilers,
						v: users.profileVisibility
					})
					.from(users)
					.where(eq(users.id, id))
			)[0];
		const before = await read();
		expect(await setPreferences(db, id, form({ ratingScale: '5' }))).toBeNull();
		expect(await read()).toEqual({ ...before, scale: 5 });
		expect(await setPreferences(db, id, form({ spoilers: 'loud' }))).toBe('badSpoilers');
		expect(await setPreferences(db, id, form({ profileVisibility: 'private' }))).toBeNull();
		expect(await read()).toEqual({ ...before, scale: 5, v: 'private' });

		await deleteAccount(db, id);
		expect(await db.$count(users, eq(users.id, id))).toBe(0);
	});
});
