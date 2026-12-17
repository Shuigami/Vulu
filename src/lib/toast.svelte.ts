/**
 * Failures shown at the bottom of the screen (src/lib/components/Toaster.svelte). Successes show
 * no text: the page itself changes, and phones confirm with a haptic (`done`).
 */
import { haptic } from './haptics';

export type Toast = { id: number; message: string };

export const toasts = $state<Toast[]>([]);
let next = 0;

export function dismiss(id: number) {
	const i = toasts.findIndex((t) => t.id === id);
	if (i !== -1) toasts.splice(i, 1);
}

/** A change went through: the success haptic, no message. */
export function done() {
	haptic('success');
}

function show(message: string) {
	const id = next++;
	toasts.push({ id, message });
	if (toasts.length > 3) toasts.shift();
	setTimeout(() => dismiss(id), 4500);
}

/** Not a failure: only where motion is reduced, in place of a celebration (#127). */
export const toastNote = show;

/** A failure: `message` for a few seconds, with the error haptic. */
export function toastError(message: string) {
	haptic('error');
	show(message);
}

/** Posts `fields` to a form action of the current page, as `use:enhance` would (no redirect). */
export function postAction(action: string, fields: Record<string, string | number | Blob>) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v instanceof Blob ? v : String(v));
	return fetch(action, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
}
