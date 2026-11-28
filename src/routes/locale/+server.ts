import { redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { isLocale, LOCALE_COOKIE } from '#lib/i18n/index.ts';
import { db } from '#lib/server/app.ts';
import { users } from '#lib/server/db/schema.ts';
import type { RequestHandler } from './$types';

// Language picker (LocalePicker.svelte): saved on the account when signed in, in a cookie anyway
// (signed-out browsing, and sign-up stores it). Without JavaScript, the form comes back here.
export const POST: RequestHandler = async ({ request, cookies, locals }) => {
	const form = await request.formData();
	const locale = form.get('locale');
	if (isLocale(locale)) {
		cookies.set(LOCALE_COOKIE, locale, {
			path: '/',
			maxAge: 60 * 60 * 24 * 365,
			httpOnly: false,
			sameSite: 'lax'
		});
		if (locals.user) await db.update(users).set({ locale }).where(eq(users.id, locals.user.id));
	}
	if (request.headers.get('x-requested-with') === 'fetch')
		return new Response(null, { status: 204 });
	// Same-site paths only
	const back = String(form.get('redirectTo') ?? '/');
	redirect(303, back.startsWith('/') && !back.startsWith('//') ? back : '/');
};
