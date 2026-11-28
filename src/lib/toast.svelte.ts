/** Short confirmations shown at the bottom of the screen (src/lib/components/Toaster.svelte). */
import { haptic } from './haptics';

/** `action`: a second button beside "Annuler", e.g. "Changer la date" (#102). */
export type ToastAction = { label: string; run: () => unknown };
export type Toast = { id: number; message: string; undo?: () => unknown; action?: ToastAction };

export const toasts = $state<Toast[]>([]);
let next = 0;

export function dismiss(id: number) {
	const i = toasts.findIndex((t) => t.id === id);
	if (i !== -1) toasts.splice(i, 1);
}

function show(message: string, undo?: Toast['undo'], action?: ToastAction) {
	const id = next++;
	toasts.push({ id, message, undo, action });
	if (toasts.length > 3) toasts.shift();
	setTimeout(() => dismiss(id), undo || action ? 6000 : 3500);
}

/** Shows `message` for a few seconds; `undo` adds an "Annuler" button. Phones confirm with a haptic. */
export function toast(message: string, undo?: Toast['undo'], action?: ToastAction) {
	haptic('success');
	show(message, undo, action);
}

/** A failure: same toast, with the error haptic. */
export function toastError(message: string) {
	haptic('error');
	show(message);
}

/** Posts `fields` to a form action of the current page, as `use:enhance` would (no redirect). */
export function postAction(action: string, fields: Record<string, string | number>) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, String(v));
	return fetch(action, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
}
