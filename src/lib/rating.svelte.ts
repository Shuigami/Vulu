/** The rating asked when a work is finished (#123): RateSheet.svelte, in the app layout. */
import type { MediaType } from './labels';

export type RatingTarget = { mediaId: number; title: string; type: MediaType };

export const rating = $state<{ target: RatingTarget | null }>({ target: null });

/**
 * Asks for a rating after a change that finished a work, unless it already has a score.
 * Called by the pages after +1, the "Page reached" sheet, the status menu and the media page.
 */
export function askRating(target: RatingTarget, score: number | null | undefined) {
	if (score == null) rating.target = target;
}
