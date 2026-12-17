import { fail, redirect } from '@sveltejs/kit';
import { auth, db, socialProviders } from '#lib/server/app.ts';
import { applyAuthCookies, authErrorCode, field } from '#lib/server/auth-form.ts';
import { requireUser } from '#lib/server/guard.ts';
import { deleteAccount, openSessions, signInMethods } from '#lib/server/settings.ts';
import { timeAgo } from '#lib/server/calendar.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const userId = requireUser(locals, url).id;
	const [methods, sessions] = await Promise.all([
		signInMethods(db, userId),
		openSessions(db, userId)
	]);
	return {
		...methods,
		providers: socialProviders,
		sessions: sessions.map((s) => ({
			id: s.id,
			device: s.device,
			current: s.id === locals.session?.id,
			when: timeAgo(s.updatedAt, locals.locale)
		}))
	};
};

export const actions: Actions = {
	// Changes the password (other sessions signed out), or sets one on an OAuth-only account
	password: async ({ request, locals, url, cookies }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		const newPassword = field(form, 'newPassword');
		try {
			if ((await signInMethods(db, userId)).hasPassword) {
				const { headers } = await auth.api.changePassword({
					body: {
						currentPassword: field(form, 'currentPassword'),
						newPassword,
						revokeOtherSessions: true
					},
					headers: request.headers,
					returnHeaders: true
				});
				applyAuthCookies(cookies, headers);
			} else {
				await auth.api.setPassword({ body: { newPassword }, headers: request.headers });
			}
		} catch (err) {
			return fail(400, { passwordError: authErrorCode(err) });
		}
		return { passwordSaved: true };
	},
	unlink: async ({ request, locals, url }) => {
		requireUser(locals, url);
		const accountId = field(await request.formData(), 'accountId');
		try {
			await auth.api.unlinkAccount({ body: { accountId }, headers: request.headers });
		} catch (err) {
			return fail(400, { linkError: authErrorCode(err) });
		}
		return { unlinked: true };
	},
	signOutOthers: async ({ request, locals, url }) => {
		requireUser(locals, url);
		await auth.api.revokeOtherSessions({ headers: request.headers });
		return { signedOut: true };
	},
	// Everything goes: asks for the username typed, signs out, then deletes the user
	deleteAccount: async ({ request, locals, url, cookies }) => {
		const user = requireUser(locals, url);
		if (field(await request.formData(), 'confirm') !== user.username)
			return fail(400, { deleteError: true });
		const { headers } = await auth.api.signOut({ headers: request.headers, returnHeaders: true });
		applyAuthCookies(cookies, headers);
		await deleteAccount(db, user.id);
		redirect(303, '/');
	}
};
