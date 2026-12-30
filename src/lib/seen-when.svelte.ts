/** "Just now or before?", asked when several episodes are marked at once (SeenWhen.svelte). */
import type { MediaType } from './labels';

type Answer = { before?: 'on' } | null;
export const seenWhen = $state<{ ask: { count: number | null } | null }>({ ask: null });
let answer: ((a: Answer) => void) | null = null;

/** Whether a change is several episodes at once, the only case asked about. */
export const asksSeenWhen = (type: MediaType, count: number | null) =>
	(type === 'tv' || type === 'anime') && (count === null || count > 1);

/**
 * Catching up on a series would otherwise put years of episodes in today's stats. Returns the
 * fields to post with the change (`before`: seen on unknown days), null when cancelled. `count`:
 * the episodes the change covers, null when the page does not know. Nothing is asked for a single
 * episode, nor for works without episodes.
 */
export function askSeenWhen(type: MediaType, count: number | null): Promise<Answer> {
	if (!asksSeenWhen(type, count)) return Promise.resolve({});
	answer?.(null);
	seenWhen.ask = { count };
	return new Promise((resolve) => (answer = resolve));
}

export function answerSeenWhen(a: Answer) {
	seenWhen.ask = null;
	answer?.(a);
	answer = null;
}
