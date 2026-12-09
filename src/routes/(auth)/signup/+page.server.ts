import { fail, redirect } from '@sveltejs/kit';
import { auth } from '#lib/server/app.ts';
import { applyAuthCookies, authErrorCode, field, safeRedirect } from '#lib/server/auth-form.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	// Posted before hydration (#147); the hydrated page signs up through the client
	default: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const email = field(form, 'email');
		const username = field(form, 'username');
		const displayName = field(form, 'displayName').trim();
		try {
			const { headers } = await auth.api.signUpEmail({
				body: { email, password: field(form, 'password'), name: displayName || username, username },
				headers: request.headers,
				returnHeaders: true
			});
			applyAuthCookies(cookies, headers);
		} catch (err) {
			return fail(400, { error: authErrorCode(err), email, username, displayName });
		}
		// A new library starts with the quick start (#130), unless a page sent here
		const to = safeRedirect(url);
		redirect(303, to === '/' ? '/start' : to);
	}
};
