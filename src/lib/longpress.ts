// Long press on touch screens, right click with a mouse, the context menu key on a keyboard: one
// action (`use:longpress`) for opening a card's menu. A tap stays a tap, and scrolling never
// presses: the press is cancelled when the finger moves or anything scrolls.

export type PressPoint = {
	/** Viewport coordinates of the press (the element's corner for the keyboard). */
	x: number;
	y: number;
	via: 'touch' | 'mouse' | 'keyboard';
};

export type LongpressOptions = {
	onpress: (at: PressPoint) => void;
	/** Milliseconds the finger stays down. */
	delay?: number;
	/** Pixels the finger may move before the press becomes a scroll. */
	tolerance?: number;
	/** Presses starting on these keep their own behaviour; `IGNORED` by default. */
	ignore?: string;
};

/** Presses starting on these keep their own behaviour (the "+1" button, fields). */
const IGNORED = 'button, input, select, textarea, label, [data-no-longpress]';

export function longpress(node: HTMLElement, options: LongpressOptions) {
	let opts = options;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let start: { x: number; y: number; id: number } | null = null;
	let fired = false;
	let lastTouch = -Infinity;
	let swallowUntil = -Infinity;
	// The card sinks while the finger stays down (`scale`, free of the `transform` of animations)
	let squeeze: Animation | undefined;
	let squeezeTimer: ReturnType<typeof setTimeout> | undefined;
	const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

	function sink(duration: number) {
		if (reduced()) return;
		squeeze = node.animate([{ scale: '1' }, { scale: '0.96' }], {
			duration,
			easing: 'cubic-bezier(0.4, 0, 0.6, 1)',
			fill: 'forwards'
		});
	}
	/** Back to its size: a springy bounce when the menu opens, a quick ease otherwise. */
	function rise(bounce: boolean) {
		clearTimeout(squeezeTimer);
		if (!squeeze) return;
		const from = getComputedStyle(node).scale;
		squeeze.cancel();
		squeeze = undefined;
		node.animate([{ scale: from === 'none' ? '1' : from }, { scale: '1' }], {
			duration: bounce ? 380 : 160,
			easing: bounce ? 'cubic-bezier(0.34, 1.8, 0.64, 1)' : 'ease-out'
		});
	}

	// While a finger is down, followed on window: once the menu opens the card is inert
	const listen = (on: boolean) => {
		const toggle = (on ? window.addEventListener : window.removeEventListener).bind(window);
		toggle('pointermove', onMove as EventListener, true);
		toggle('pointerup', onUp as EventListener, true);
		toggle('pointercancel', onUp as EventListener, true);
		// Capture: the row scrolling horizontally does not bubble to window
		toggle('scroll', cancel, true);
	};
	function cancel() {
		rise(false);
		clearTimeout(timer);
		timer = undefined;
		start = null;
	}
	function fire() {
		const at = start;
		rise(true);
		cancel();
		if (!at) return;
		fired = true;
		opts.onpress({ x: at.x, y: at.y, via: 'touch' });
	}
	function onMove(e: PointerEvent) {
		const tolerance = opts.tolerance ?? 8;
		if (
			start?.id === e.pointerId &&
			Math.hypot(e.clientX - start.x, e.clientY - start.y) > tolerance
		)
			cancel();
	}
	function onUp(e: PointerEvent) {
		cancel();
		listen(false);
		// The click following the finger's release must not open the card's link
		if (fired) swallowUntil = e.timeStamp + 600;
		fired = false;
	}

	const onDown = (e: PointerEvent) => {
		if (e.pointerType === 'mouse') return;
		lastTouch = e.timeStamp;
		cancel();
		fired = false;
		const ignore = opts.ignore ?? IGNORED;
		if (!e.isPrimary || (ignore && (e.target as Element | null)?.closest(ignore))) return;
		start = { x: e.clientX, y: e.clientY, id: e.pointerId };
		listen(true);
		const delay = opts.delay ?? 500;
		timer = setTimeout(fire, delay);
		// Not at once: a tap or the start of a scroll does not flicker the card
		squeezeTimer = setTimeout(() => sink(delay - 100), 100);
	};
	const onClick = (e: MouseEvent) => {
		if (e.timeStamp > swallowUntil) return;
		swallowUntil = -Infinity;
		e.preventDefault();
		e.stopPropagation();
	};
	const onContextMenu = (e: MouseEvent) => {
		e.preventDefault();
		// Handled here: a card around (its own long press) does not open its menu too
		e.stopPropagation();
		// Android sends its own long press as a context menu: it opens ours if the finger is still down
		if (e.timeStamp - lastTouch < 1500) {
			if (timer) fire();
			return;
		}
		// The context menu key (or Shift+F10) has no pointer position
		if (e.clientX === 0 && e.clientY === 0) {
			const box = node.getBoundingClientRect();
			opts.onpress({ x: box.left + 16, y: box.top + 16, via: 'keyboard' });
		} else opts.onpress({ x: e.clientX, y: e.clientY, via: 'mouse' });
	};

	node.addEventListener('pointerdown', onDown);
	node.addEventListener('click', onClick, true);
	node.addEventListener('contextmenu', onContextMenu);
	return {
		update(next: LongpressOptions) {
			opts = next;
		},
		destroy() {
			cancel();
			listen(false);
			node.removeEventListener('pointerdown', onDown);
			node.removeEventListener('click', onClick, true);
			node.removeEventListener('contextmenu', onContextMenu);
		}
	};
}

/** True when a touch on a scrolled row was a scroll, not a tap (see `scrolltap`). */
export function wasScroll(
	g: { moved: number; scrolled: boolean; glidingFor: number },
	tolerance = 10
) {
	// The row still moving when the finger landed (momentum, snap): the tap only stops it
	return g.moved > tolerance || g.scrolled || g.glidingFor < 100;
}

/**
 * On a row scrolled sideways (`use:scrolltap`): a touch that moves, during which the row
 * scrolls, or that lands on a row still gliding, is a scroll, and the click that follows is
 * swallowed. A still tap opens at once; mouse and keyboard are unchanged.
 */
export function scrolltap(node: HTMLElement) {
	let lastScroll = -Infinity;
	let start: { x: number; y: number; id: number; at: number } | null = null;
	let moved = 0;
	let scrolled = false;
	let swallowUntil = -Infinity;

	const onScroll = (e: Event) => {
		lastScroll = e.timeStamp;
		if (start) scrolled = true;
	};
	const onDown = (e: PointerEvent) => {
		swallowUntil = -Infinity;
		if (e.pointerType === 'mouse' || !e.isPrimary) return;
		start = { x: e.clientX, y: e.clientY, id: e.pointerId, at: e.timeStamp - lastScroll };
		moved = 0;
		scrolled = false;
	};
	// On window: once the browser scrolls the row it may stop sending moves to the node
	const onMove = (e: PointerEvent) => {
		if (start?.id === e.pointerId)
			moved = Math.max(moved, Math.hypot(e.clientX - start.x, e.clientY - start.y));
	};
	const onUp = (e: PointerEvent) => {
		if (start?.id !== e.pointerId) return;
		if (wasScroll({ moved, scrolled, glidingFor: start.at })) swallowUntil = e.timeStamp + 600;
		start = null;
	};
	const onClick = (e: MouseEvent) => {
		if (e.timeStamp > swallowUntil) return;
		swallowUntil = -Infinity;
		e.preventDefault();
		e.stopPropagation();
	};

	node.addEventListener('scroll', onScroll, { passive: true });
	node.addEventListener('pointerdown', onDown, true);
	node.addEventListener('click', onClick, true);
	window.addEventListener('pointermove', onMove, true);
	window.addEventListener('pointerup', onUp, true);
	window.addEventListener('pointercancel', onUp, true);
	return {
		destroy() {
			node.removeEventListener('scroll', onScroll);
			node.removeEventListener('pointerdown', onDown, true);
			node.removeEventListener('click', onClick, true);
			window.removeEventListener('pointermove', onMove, true);
			window.removeEventListener('pointerup', onUp, true);
			window.removeEventListener('pointercancel', onUp, true);
		}
	};
}
