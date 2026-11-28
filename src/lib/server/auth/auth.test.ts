import { randomUUID } from 'node:crypto';
import { eq, like } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { createDb } from '../db';
import { accounts, sessions, users } from '../db/schema';
import type { Mail } from '../mail';
import { createAuth } from '.';
import { usernameBase } from './username';

// Integration test: needs a migrated database (pnpm db:up && pnpm db:migrate).
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const db = createDb(url);
const auth = createAuth(db, {
	secret: 'test-secret-test-secret-test-secret',
	baseURL: 'http://localhost:5173'
});

// Every address of this run shares a unique domain, so cleanup never touches real data.
const domain = `${randomUUID().slice(0, 8)}.test.vulu`;
const email = (local: string) => `${local}@${domain}`;
const signUp = (body: { email: string; username?: string }) =>
	auth.api.signUpEmail({ body: { password: 'correct horse battery', name: 'Test', ...body } });

afterAll(async () => {
	await db.delete(users).where(like(users.email, `%@${domain}`));
	await db.$client.end();
});

describe('sign-up', () => {
	it('creates the user with the chosen username, no invite needed', async () => {
		const address = email('alice');
		const username = `alice_${domain.slice(0, 8)}`;
		const res = await signUp({ email: address, username });
		expect(res.user).toMatchObject({ email: address, username });

		const signIn = await auth.api.signInEmail({
			body: { email: address, password: 'correct horse battery' }
		});
		expect(signIn.token).toBeTruthy();
	});

	it('rejects an invalid username', async () => {
		const address = email('bob');
		await expect(signUp({ email: address, username: 'no spaces!' })).rejects.toMatchObject({
			body: { code: 'INVALID_USERNAME' }
		});
	});

	it('derives a free username when none is given (OAuth sign-up)', async () => {
		const local = `carol${domain.slice(0, 8)}`;
		const first = email(local);
		const second = `${local}@other-${domain}`;

		const a = await signUp({ email: first });
		const b = await signUp({ email: second });
		expect((a.user as { username: string }).username).toBe(local);
		expect((b.user as { username: string }).username).toBe(`${local}_2`);
		await db.delete(users).where(like(users.email, second));
	});

	it('stores the language the visitor was browsing in (#99)', async () => {
		const fr = await auth.api.signUpEmail({
			body: { email: email('dora'), password: 'correct horse battery', name: 'Dora' },
			headers: new Headers({ cookie: 'locale=fr' })
		});
		const en = await signUp({ email: email('eve') });
		const odd = await auth.api.signUpEmail({
			body: { email: email('finn'), password: 'correct horse battery', name: 'Finn' },
			headers: new Headers({ cookie: 'locale=xx' })
		});
		const locale = async (id: string) =>
			(await db.select({ locale: users.locale }).from(users).where(eq(users.id, id)))[0].locale;
		expect(await locale(fr.user.id)).toBe('fr');
		expect(await locale(en.user.id)).toBe('en');
		expect(await locale(odd.user.id)).toBe('en');
	});
});

describe('account linking', () => {
	it('drops the password and the sessions when Google is linked to a password account', async () => {
		const address = email('linked');
		const { user } = await signUp({ email: address, username: `linked_${domain.slice(0, 8)}` });
		expect(await db.$count(sessions, eq(sessions.userId, user.id))).toBe(1);

		// What the OAuth callback does when the e-mail already has an account
		const ctx = await auth.$context;
		await ctx.internalAdapter.linkAccount({
			userId: user.id,
			providerId: 'google',
			accountId: `g-${domain}`
		});

		const left = await db
			.select({ providerId: accounts.providerId })
			.from(accounts)
			.where(eq(accounts.userId, user.id));
		expect(left).toEqual([{ providerId: 'google' }]);
		expect(await db.$count(sessions, eq(sessions.userId, user.id))).toBe(0);
		await expect(
			auth.api.signInEmail({ body: { email: address, password: 'correct horse battery' } })
		).rejects.toBeDefined();
	});

	it('trusts Google without a verified local e-mail', () => {
		expect(auth.options.account?.accountLinking).toMatchObject({
			trustedProviders: ['google'],
			requireLocalEmailVerified: false
		});
	});
});

describe('usernameBase', () => {
	it('keeps only allowed characters', () => {
		expect(usernameBase('jean.dupont')).toBe('jean_dupont');
		expect(usernameBase('Élodie')).toBe('Elodie');
		expect(usernameBase('a')).toBe('a__');
		expect(usernameBase('...')).toBe('user');
		expect(usernameBase('x'.repeat(40))).toHaveLength(24);
	});
});

describe('password reset', () => {
	const sent: Mail[] = [];
	const mailing = createAuth(db, {
		secret: 'test-secret-test-secret-test-secret',
		baseURL: 'http://localhost:5173',
		sendMail: async (mail) => void sent.push(mail)
	});
	const tick = () => new Promise((r) => setTimeout(r, 50));

	it('mails a one-hour link and sets the new password with its token', async () => {
		const address = email('forgetful');
		await signUp({ email: address, username: `forget_${domain.slice(0, 8)}` });

		await mailing.api.requestPasswordReset({
			body: { email: address, redirectTo: '/reset-password' }
		});
		await tick();
		expect(sent).toHaveLength(1);
		expect(sent[0].to).toBe(address);
		const token = sent[0].text.match(/\/reset-password\/([^?\s]+)/)?.[1];
		expect(token).toBeTruthy();

		await mailing.api.resetPassword({ body: { token: token!, newPassword: 'new horse battery' } });
		await expect(
			auth.api.signInEmail({ body: { email: address, password: 'correct horse battery' } })
		).rejects.toBeDefined();
		const signIn = await auth.api.signInEmail({
			body: { email: address, password: 'new horse battery' }
		});
		expect(signIn.user.email).toBe(address);
		// A token works once
		await expect(
			mailing.api.resetPassword({ body: { token: token!, newPassword: 'third horse battery' } })
		).rejects.toBeDefined();
	});

	it('answers the same for an unknown address and sends nothing', async () => {
		const before = sent.length;
		await mailing.api.requestPasswordReset({ body: { email: email('nobody') } });
		await tick();
		expect(sent).toHaveLength(before);
	});
});
