import { fail } from '@sveltejs/kit';
import { auth } from '#lib/server/app.ts';
import { authErrorCode, field } from '#lib/server/auth-form.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	// Posted before hydration (#147); the hydrated page asks through the client
	default: async ({ request }) => {
		const form = await request.formData();
		try {
			await auth.api.requestPasswordReset({
				body: { email: field(form, 'email'), redirectTo: '/reset-password' },
				headers: request.headers
			});
		} catch (err) {
			return fail(400, { error: authErrorCode(err) });
		}
		return { sent: true };
	}
};
