/**
 * The iPhone's own "back" gesture, a swipe from the screen's edge. iOS slides the page away over a
 * picture it took of the previous one, then uncovers the real page. Three things for that to look
 * like one move:
 *
 * - the picture is only shown for history entries whose scroll restoration is `auto`, or scrolled
 *   exactly like the page being left (WebKit's `ViewGestureControllerIOS.mm`); else a plain
 *   background slides in. SvelteKit sets `manual`, so entries are put back to `auto` while they are
 *   current, and to `manual` as they are returned to (SvelteKit restores the scroll itself);
 * - the previous page's data is asked for as the finger lands on the edge, so that the page is back
 *   under the picture before iOS takes it away;
 * - our own page transition stays out of it.
 */
import { preloadData } from '$app/navigation';
import { hapticSupport } from './haptics.ts';

/** How far from the edge iOS starts the gesture (px, with some room). */
const EDGE = 30;
/** The page left is off the screen this long after the finger lets go; the picture stays longer. */
const SLIDE_MS = 200;
/** A gesture the browser does not announce: an edge touch it took over this recently. */
const RECENT_MS = 1500;
const HIDDEN = 'data-swiped-back';

/** When the swipe being followed let go, null outside of one. */
let left: number | null = null;

/** True from the end of the swipe to the previous page's arrival. */
export const swipedBack = () => left !== null;

/** Until the page left has slid off the screen: what it shows must not change before. */
export const slidOff = () =>
	new Promise<void>((done) => setTimeout(done, (left ?? 0) + SLIDE_MS - performance.now()));

const isIos = () => hapticSupport().startsWith('ios');

/** The current entry's picture may be shown when it is swiped back to. */
export function keepPicture() {
	if (isIos()) history.scrollRestoration = 'auto';
}

/** The previous page has arrived. */
export function swipeSettled() {
	left = null;
	document.documentElement.removeAttribute(HIDDEN);
	keepPicture();
}

export function installBackSwipe() {
	if (!isIos()) return;
	let edge: number | null = null;
	let taken = -Infinity;

	function start(e: TouchEvent) {
		edge = e.touches.length === 1 && e.touches[0].clientX < EDGE ? performance.now() : null;
		if (edge === null || !('navigation' in window)) return;
		const at = navigation.currentEntry?.index ?? 0;
		const previous = at > 0 ? navigation.entries()[at - 1]?.url : null;
		if (previous) preloadData(previous).catch(() => {});
	}
	// iOS cancels the touch it takes over
	const cancel = () => {
		if (edge !== null) taken = performance.now();
	};

	function pop(e: PopStateEvent) {
		// During the event, before the browser moves the page being left to the other one's scroll
		history.scrollRestoration = 'manual';
		if (!e.hasUAVisualTransition && performance.now() - taken > RECENT_MS) return;
		taken = -Infinity;
		const mine = (left = performance.now());
		// Data slower than the gesture: nothing rather than the page that was just swiped away
		setTimeout(() => {
			if (left === mine) document.documentElement.setAttribute(HIDDEN, '');
		}, SLIDE_MS + 50);
		// Never for long, whatever happened to the navigation
		setTimeout(() => {
			if (left === mine) swipeSettled();
		}, 5000);
	}

	addEventListener('touchstart', start, { passive: true });
	addEventListener('touchcancel', cancel, { passive: true });
	addEventListener('popstate', pop);
	return () => {
		removeEventListener('touchstart', start);
		removeEventListener('touchcancel', cancel);
		removeEventListener('popstate', pop);
	};
}
