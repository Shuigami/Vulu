// App-only: the auth pages' form actions (#147). The pages sign in through the Better Auth client
// once hydrated; these actions take the same forms when they are posted before (slow phone,
// slow network) or without JavaScript, instead of a 405.
import type { Cookies } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';

/** Copies the session cookies Better Auth set on its response onto the page's response. */
export function applyAuthCookies(cookies: Cookies, headers: Headers) {
	const set = headers.get('set-cookie');
	if (!set) return;
	for (const [name, attributes] of parseSetCookieHeader(set))
		cookies.set(name, attributes.value, {
			...toCookieOptions(attributes),
			path: attributes.path || '/'
		});
}

/** The Better Auth error code of a failed call (translated by the page), else 'unknown'. */
export function authErrorCode(err: unknown): string {
	if (err instanceof APIError) {
		const code = (err.body as { code?: unknown } | undefined)?.code;
		if (typeof code === 'string') return code;
	}
	console.error('[auth] form action failed', err);
	return 'unknown';
}

/** `?redirectTo=` when it is a same-site path, else '/' (no open redirect). */
export function safeRedirect(url: URL): string {
	const target = url.searchParams.get('redirectTo') ?? '/';
	return target.startsWith('/') && !target.startsWith('//') ? target : '/';
}

export const field = (form: FormData, name: string) => String(form.get(name) ?? '');
