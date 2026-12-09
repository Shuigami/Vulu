import { fail, redirect } from '@sveltejs/kit';
import { auth } from '#lib/server/app.ts';
import { applyAuthCookies, authErrorCode, field, safeRedirect } from '#lib/server/auth-form.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	// Posted before hydration (#147); the hydrated page signs in through the client
	default: async ({ request, cookies, url }) => {
		const form = await request.formData();
		const email = field(form, 'email');
		try {
			const { headers } = await auth.api.signInEmail({
				body: { email, password: field(form, 'password') },
				headers: request.headers,
				returnHeaders: true
			});
			applyAuthCookies(cookies, headers);
		} catch (err) {
			return fail(400, { error: authErrorCode(err), email });
		}
		redirect(303, safeRedirect(url));
	}
};
