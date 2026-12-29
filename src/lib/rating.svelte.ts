/**
 * The rating asked when a work is finished, or an episode seen (#123): first a discreet notice (RatePrompt.svelte,
 * nothing blocked, gone after a few seconds), whose tap opens the rating sheet (RateSheet.svelte).
 * Both live in the app layout.
 */
import { celebrate } from './celebrate.svelte';
import { i18n } from './i18n/page.svelte';
import type { MediaType } from './labels';
import type { EpisodeToRate } from './server/episodes';

export type RatingTarget = {
	mediaId: number;
	title: string;
	type: MediaType;
	posterUrl?: string | null;
	/** An episode seen, rated on its own (stars only), instead of the work. */
	episode?: EpisodeToRate | null;
	/** Opened from the media page to change the work's own rating and review: filled with them. */
	edit?: { halves: number; review: string; spoiler: boolean };
};

/** The page whose stars rate the target: no need to ask there. */
const pageOf = (t: RatingTarget) =>
	t.episode ? `/media/${t.mediaId}/episodes/${t.episode.id}` : `/media/${t.mediaId}`;

/** Kept for the session: a work finished on its own page is asked about on the next page. */
const KEY = 'vulu:rate-next';

export const rating = $state<{
	/** The notice on screen. */
	prompt: RatingTarget | null;
	/** The rating sheet, open. */
	target: RatingTarget | null;
}>({ prompt: null, target: null });

/** The notice was tapped: on to the rating sheet. */
export function openRating() {
	rating.target = rating.prompt;
	rating.prompt = null;
}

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
	// Every call without an episode follows a completion: celebrated first (#127)
	if (!target.episode) celebrate(i18n.m.celebrate.completed(target.title), target.type);
	if (score != null) return;
	if (!later) rating.prompt = target;
	else sessionStorage.setItem(KEY, JSON.stringify(target));
}

/**
 * Rated meanwhile: nothing left to ask. `episodeId`: an episode rated, null the work itself, 'all'
 * the work removed (its episodes too), or its last +1 taken back.
 */
export function forgetRating(mediaId: number, episodeId: number | null | 'all' = null) {
	const matches = (t: RatingTarget | null) =>
		t?.mediaId === mediaId && (episodeId === 'all' || (t.episode?.id ?? null) === episodeId);
	if (matches(pending())) sessionStorage.removeItem(KEY);
	if (matches(rating.prompt)) rating.prompt = null;
}

/** After each navigation (app layout): asks about a work finished on the page left. */
export function askPendingRating(pathname: string) {
	const next = pending();
	if (!next || pathname === pageOf(next)) return;
	sessionStorage.removeItem(KEY);
	if (!rating.target) rating.prompt = next;
}
