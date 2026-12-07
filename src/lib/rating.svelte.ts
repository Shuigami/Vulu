/** The rating asked when a work is finished (#123): RateSheet.svelte, in the app layout. */
import type { MediaType } from './labels';

export type RatingTarget = { mediaId: number; title: string; type: MediaType };

/** Kept for the session: a work finished on its own page is asked about on the next page. */
const KEY = 'vulu:rate-next';

export const rating = $state<{ target: RatingTarget | null }>({ target: null });

function pending(): RatingTarget | null {
	try {
		return JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
	} catch {
		return null;
	}
}

/**
 * Asks for a rating after a change that finished a work, unless it already has a score. At once
 * where the change was made in place (home, library); `later` on the media page and in the quick
 * add, where the stars are at hand: then on the next page, if the work is still not rated there.
 */
export function askRating(
	target: RatingTarget,
	score: number | null | undefined,
	{ later = false } = {}
) {
	if (score != null) return;
	if (!later) rating.target = target;
	else sessionStorage.setItem(KEY, JSON.stringify(target));
}

/** Rated (or removed) meanwhile: nothing left to ask. */
export function forgetRating(mediaId: number) {
	if (pending()?.mediaId === mediaId) sessionStorage.removeItem(KEY);
}

/** After each navigation (app layout): asks about a work finished on the page left. */
export function askPendingRating(pathname: string) {
	const next = pending();
	if (!next || pathname === `/media/${next.mediaId}`) return;
	sessionStorage.removeItem(KEY);
	rating.target ??= next;
}
