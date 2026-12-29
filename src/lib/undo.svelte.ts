/**
 * The last +1, taken back for a few seconds from the card it was made on (home, library, tonight,
 * calendar). Several +1 on the same work in a row are undone together; another work's replaces them.
 */
import { invalidateAll } from '$app/navigation';
import { resolve } from '$app/paths';
import type { PlaceUndo } from './book-progress';
import { i18n } from './i18n/page.svelte';
import { forgetRating } from './rating.svelte';
import { done, toastError } from './toast.svelte';

const UNDO_MS = 6000;

type Last = { entryId: number; mediaId: number; count: number; undo: PlaceUndo };
let last = $state<Last | null>(null);
let bye: ReturnType<typeof setTimeout> | undefined;

/** How many +1 can be taken back on this entry; 0 when none. */
export const undoable = (entryId: number) => (last?.entryId === entryId ? last.count : 0);

/** A +1 went through: `undo` is what the server gave to take it back. */
export function remember(entry: { id: number; mediaId: number }, undo: PlaceUndo | undefined) {
	clearTimeout(bye);
	if (!undo) return void (last = null);
	const before = last?.entryId === entry.id ? last : null;
	last = {
		entryId: entry.id,
		mediaId: entry.mediaId,
		count: (before?.count ?? 0) + 1,
		// Back to before the first of them
		undo: before
			? { state: before.undo.state, events: [...before.undo.events, ...undo.events] }
			: undo
	};
	bye = setTimeout(() => (last = null), UNDO_MS);
}

/** Takes the +1s back; returns the progress they started from, null when it failed. */
export async function undoLast(reload = true): Promise<number | null> {
	const change = last;
	if (!change) return null;
	clearTimeout(bye);
	last = null;
	try {
		const res = await fetch(resolve('entry/undo'), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ entryId: change.entryId, undo: change.undo })
		});
		if (!res.ok) throw new Error('undo');
	} catch {
		toastError(i18n.m.common.undoFailed);
		return null;
	}
	forgetRating(change.mediaId, 'all');
	done();
	if (reload) await invalidateAll();
	return change.undo.state.progress;
}
