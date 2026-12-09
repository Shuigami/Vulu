import { fail, redirect } from '@sveltejs/kit';
import { auth } from '#lib/server/app.ts';
import { authErrorCode, field } from '#lib/server/auth-form.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	// Posted before hydration (#147); the hydrated page resets through the client
	default: async ({ request, url }) => {
		const form = await request.formData();
		const newPassword = field(form, 'password');
		if (newPassword !== field(form, 'confirm')) return fail(400, { error: 'mismatch' });
		try {
			await auth.api.resetPassword({
				body: { newPassword, token: url.searchParams.get('token') ?? '' },
				headers: request.headers
			});
		} catch (err) {
			return fail(400, { error: authErrorCode(err) });
		}
		redirect(303, '/login?reset=1');
	}
};
