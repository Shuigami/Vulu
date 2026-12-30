import { building } from '$app/env';
import type { Handle } from '@sveltejs/kit/hooks';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { acceptedLocale, isLocale, LOCALE_COOKIE } from '#lib/i18n/index.ts';
import { auth } from '#lib/server/app.ts';
import { requestLocale } from '#lib/server/titles.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const session = building ? null : await auth.api.getSession({ headers: event.request.headers });
	event.locals.user = session?.user ?? null;
	event.locals.session = session?.session ?? null;
	// Account language when signed in, else the visitor's choice, else the browser's language
	const chosen = session?.user.locale ?? event.cookies.get(LOCALE_COOKIE);
	event.locals.locale = isLocale(chosen)
		? chosen
		: acceptedLocale(event.request.headers.get('accept-language'));
	// Set by the theme toggle; empty means "follow the system" (layout.css).
	const cookie = event.cookies.get('theme');
	const theme = cookie === 'light' || cookie === 'dark' ? cookie : '';
	// Page width, per device (settings > appearance): "wide" uses the whole window
	const layout = event.cookies.get('layout') === 'wide' ? 'wide' : '';
	const themed: typeof resolve = (e, opts) =>
		resolve(e, {
			...opts,
			transformPageChunk: ({ html }) =>
				html
					.replace('%vulu.theme%', theme)
					.replace('%vulu.layout%', layout)
					.replace('%vulu.lang%', event.locals.locale)
		});
	// Serves /api/auth/* and passes every other request to SvelteKit; queries built while
	// serving it read works in its language (#180), streamed promises included
	return requestLocale.run(event.locals.locale, () =>
		svelteKitHandler({ event, resolve: themed, auth, building })
	);
};
