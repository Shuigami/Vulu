// Better Auth setup, mapped onto the app's own `users` table (see docs/schema.sql).
// Free of $env so tests can build an instance; the app instance lives in src/lib/server/app.ts.
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, getSessionFromCtx } from 'better-auth/api';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db';
import { accounts, sessions, users, verifications } from '../db/schema';
import { acceptedLocale, DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, messages } from '../../i18n';
import { createMailer, resetPasswordMail, type SendMail } from '../mail';
import { USERNAME_RE } from '../../username';
import { availableUsername, usernameBase } from './username';

type OAuthCredentials = { clientId: string; clientSecret: string };

export type AuthConfig = {
	secret: string;
	baseURL: string;
	google?: OAuthCredentials;
	github?: OAuthCredentials;
	/** Defaults to printing e-mails to the console. */
	sendMail?: SendMail;
};

/** Error codes returned to the client, translated in src/lib/auth-errors.ts. */
export const AUTH_ERRORS = {
	INVALID_USERNAME: 'INVALID_USERNAME',
	USERNAME_TAKEN: 'USERNAME_TAKEN'
} as const;

export function createAuth(db: Db, config: AuthConfig) {
	const sendMail = config.sendMail ?? createMailer();
	return betterAuth({
		secret: config.secret,
		baseURL: config.baseURL,
		database: drizzleAdapter(db, {
			provider: 'pg',
			schema: { users, sessions, accounts, verifications }
		}),
		user: {
			modelName: 'users',
			fields: { name: 'displayName', image: 'avatarUrl' },
			additionalFields: {
				username: { type: 'string', required: false, input: true },
				// Read-only here: exposed in the session to display scores in the user's scale
				ratingScale: { type: 'number', required: false, input: false },
				// Spoiler protection (#125), set from /settings
				spoilers: { type: 'string', required: false, input: false },
				// Interface language, set from /locale (hooks.server.ts reads it from the session)
				locale: { type: 'string', required: false, input: false }
			}
		},
		session: { modelName: 'sessions' },
		account: {
			modelName: 'accounts',
			// Signing in with Google (or GitHub, verified e-mail) on an existing password account links
			// it. Local e-mails are not verified, so the password is dropped on link (account hook below).
			accountLinking: { trustedProviders: ['google'], requireLocalEmailVerified: false }
		},
		verification: { modelName: 'verifications' },
		advanced: { database: { generateId: 'uuid' } },
		// shortcut: no e-mail verification yet, only password reset sends e-mails.
		emailAndPassword: {
			enabled: true,
			resetPasswordTokenExpiresIn: 60 * 60,
			revokeSessionsOnPasswordReset: true,
			sendResetPassword: async ({ user, url }) => {
				// In the account's language; not awaited: answer time must not reveal whether the
				// address has an account
				const { locale } = user as { locale?: unknown };
				const lang = isLocale(locale) ? locale : DEFAULT_LOCALE;
				const name = user.name || messages(lang).resetMail.you;
				void sendMail(resetPasswordMail(user.email, name, url, lang)).catch((err) =>
					console.error('[auth] reset e-mail failed', err)
				);
			}
		},
		socialProviders: {
			...(config.google && { google: config.google }),
			...(config.github && { github: config.github })
		},
		databaseHooks: {
			account: {
				create: {
					// The provider proved the e-mail is theirs: whoever set the password (maybe someone who
					// signed up with this address first) loses access. "Mot de passe oublié" sets a new one.
					after: async (account, ctx) => {
						if (account.providerId === 'credential') return;
						// Linked from the settings (#186) by the signed-in owner: the password is theirs
						const session = ctx && (await getSessionFromCtx(ctx).catch(() => null));
						if (session?.user.id === account.userId) return;
						const removed = await db
							.delete(accounts)
							.where(
								and(eq(accounts.userId, account.userId), eq(accounts.providerId, 'credential'))
							)
							.returning({ id: accounts.id });
						// Runs before the new sign-in session is created
						if (removed.length)
							await db.delete(sessions).where(eq(sessions.userId, account.userId));
					}
				}
			},
			user: {
				create: {
					// Runs for every sign-up method (password, Google, GitHub).
					before: async (user, ctx) => {
						const requested = (user as { username?: unknown }).username;
						let username: string;
						if (typeof requested === 'string' && requested !== '') {
							if (!USERNAME_RE.test(requested)) {
								throw new APIError('BAD_REQUEST', {
									code: AUTH_ERRORS.INVALID_USERNAME,
									message: 'Invalid username'
								});
							}
							if ((await db.$count(users, eq(users.username, requested))) > 0) {
								throw new APIError('BAD_REQUEST', {
									code: AUTH_ERRORS.USERNAME_TAKEN,
									message: 'Username already taken'
								});
							}
							username = requested;
						} else {
							// OAuth sign-up: no form, derive it from the e-mail (editable later).
							username = await availableUsername(
								db,
								usernameBase(user.email.toLowerCase().split('@')[0])
							);
						}
						// The language the visitor was browsing in (cookie set by the picker), else the browser's
						const cookie = ctx?.getCookie(LOCALE_COOKIE);
						const locale = isLocale(cookie)
							? cookie
							: acceptedLocale(ctx?.headers?.get('accept-language'));
						return { data: { ...user, username, locale } };
					}
				}
			}
		}
	});
}

export type Auth = ReturnType<typeof createAuth>;
export type SessionUser = Auth['$Infer']['Session']['user'];
export type Session = Auth['$Infer']['Session']['session'];
