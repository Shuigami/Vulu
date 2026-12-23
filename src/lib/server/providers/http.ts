// HTTP plumbing shared by the provider clients: rate limiting, timeouts, retries.
// Provider calls only happen in the worker (a single process), so in-memory limiting is enough.

export const USER_AGENT = 'Vulu (https://github.com/Shuigami/Vulu)';

export type Fetch = typeof fetch;

/** Spaces request starts so that at most `perMinute` requests start per minute. */
export function createRateLimiter(perMinute: number) {
	const interval = 60_000 / perMinute;
	let next = 0;
	return async function wait(): Promise<void> {
		const now = Date.now();
		const at = Math.max(now, next);
		next = at + interval;
		if (at > now) await new Promise((r) => setTimeout(r, at - now));
	};
}
export type RateLimiter = ReturnType<typeof createRateLimiter>;

export class ProviderError extends Error {
	constructor(
		readonly provider: string,
		readonly status: number,
		message: string
	) {
		super(`${provider}: ${message}`);
	}
}

const RETRIES = 3;

type ProviderInit = RequestInit & { fetch: Fetch; limiter: RateLimiter; timeoutMs?: number };

/**
 * Fetches JSON through the limiter. Retries on 429 (honouring Retry-After), 5xx and dropped
 * connections; returns null on 404 so callers can tell "not found" from a failure.
 */
export async function fetchJson<T>(
	provider: string,
	url: string,
	init: ProviderInit
): Promise<T | null> {
	const res = await fetchProvider(provider, url, init);
	return res && ((await res.json()) as T);
}

/** Same, for a provider that answers in text (XML). */
export async function fetchText(provider: string, url: string, init: ProviderInit) {
	const headers = { Accept: 'application/xml', ...init.headers };
	const res = await fetchProvider(provider, url, { ...init, headers });
	return res && res.text();
}

async function fetchProvider(
	provider: string,
	url: string,
	init: ProviderInit
): Promise<Response | null> {
	const { fetch: doFetch, limiter, timeoutMs = 10_000, ...request } = init;
	for (let attempt = 0; ; attempt++) {
		await limiter();
		let res: Response;
		try {
			res = await doFetch(url, {
				...request,
				headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...request.headers },
				signal: AbortSignal.timeout(timeoutMs)
			});
		} catch (err) {
			// A connection reset (Open Library drops some) is worth another try, a timeout is not
			if (!(err instanceof TypeError) || attempt >= RETRIES) throw err;
			continue;
		}
		if (res.ok) return res;
		if (res.status === 404) return null;
		const retryable = res.status === 429 || res.status >= 500;
		if (!retryable || attempt >= RETRIES) {
			throw new ProviderError(provider, res.status, `HTTP ${res.status} for ${redact(url)}`);
		}
		const retryAfter = Number(res.headers.get('Retry-After'));
		const delay = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
		await new Promise((r) => setTimeout(r, Math.min(delay, 60_000)));
	}
}

/** Keeps API keys out of error messages and logs. */
const redact = (url: string) => url.replace(/(api_key=)[^&]+/, '$1***');
