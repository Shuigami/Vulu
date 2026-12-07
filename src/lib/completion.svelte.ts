/** The completion date picker (#102), opened from the media page (CompletionDate.svelte). */
import type { MediaType } from './labels';

export type CompletionTarget = {
	mediaId: number;
	type: MediaType;
	/** Release date (YYYY-MM-DD), null when there is none; left out when the page does not know it. */
	release?: string | null;
	/** A past viewing to redate, instead of the entry's own completion. */
	eventId?: number;
	/** Adds a viewing before this one instead of dating the current one. */
	add?: boolean;
};

export const completion = $state<{ target: CompletionTarget | null }>({ target: null });

export const editCompletion = (target: CompletionTarget) => (completion.target = target);
