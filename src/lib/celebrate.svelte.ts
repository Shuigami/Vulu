/**
 * Small celebrations (#127): a work completed, a yearly goal reached, a streak of 7, 30 or 100
 * days. A burst of the type's colour where the member last tapped (or around the focused element),
 * with the success haptic; under reduced motion, a short message instead (Toaster).
 */
import { haptic } from './haptics';
import type { MediaType } from './labels';
import { toastNote } from './toast.svelte';

export type Burst = { id: number; x: number; y: number; type: MediaType | null };

export const bursts = $state<Burst[]>([]);
/** The message read by screen readers with the burst. */
export const announce = $state<{ text: string }>({ text: '' });
export const STREAK_MILESTONES = [7, 30, 100] as const;

let next = 0;
let lastTap: { x: number; y: number; at: number } | null = null;

/** App layout, on every pointerdown: where the burst starts. */
export function trackTap(e: PointerEvent) {
	lastTap = { x: e.clientX, y: e.clientY, at: Date.now() };
}

function origin() {
	if (lastTap && Date.now() - lastTap.at < 10_000) return lastTap;
	const el = document.activeElement;
	if (el && el !== document.body) {
		const r = el.getBoundingClientRect();
		if (r.width || r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
	}
	return { x: innerWidth / 2, y: innerHeight * 0.66 };
}

export function celebrate(message: string, type: MediaType | null = null) {
	haptic('success');
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
		toastNote(message);
		return;
	}
	const id = next++;
	bursts.push({ id, ...origin(), type });
	announce.text = message;
	setTimeout(() => {
		const i = bursts.findIndex((b) => b.id === id);
		if (i !== -1) bursts.splice(i, 1);
	}, 1100);
}

/** The streak milestone crossed between two readings, if any (the highest). */
export function streakMilestone(before: number, after: number) {
	return [...STREAK_MILESTONES].reverse().find((n) => before < n && after >= n) ?? null;
}
