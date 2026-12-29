// Long press, then drag to reorder the items (the node's children) of a grid: one's favorites on
// the profile. Touch, mouse and pen. Moving before the delay is a scroll and cancels; a tap stays
// a tap, and the click that ends a drag is swallowed.
import { haptic } from './haptics';

export type SortableOptions = {
	/** The dragged item passed over the item at `to`: move it there (indexes among the children). */
	onmove: (from: number, to: number) => void;
	/** The drag ended: save the order. */
	ondrop: () => void;
	disabled?: boolean;
	/** Dragged by this part of the item only, at once: the rest of it keeps its own gestures. */
	handle?: string;
	/** Milliseconds the finger stays down. */
	delay?: number;
};

/** Presses starting on these keep their own behaviour (the arrows). */
const IGNORED = 'button, input, select, textarea, label';

export function sortable(node: HTMLElement, options: SortableOptions) {
	let opts = options;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let start: { x: number; y: number; id: number } | null = null;
	let item: HTMLElement | null = null;
	let grab = { x: 0, y: 0 };
	let last = { x: 0, y: 0 };

	const children = () => [...node.children] as HTMLElement[];

	/** Keeps the dragged item under the finger, wherever the list has put it. */
	function place() {
		if (!item) return;
		item.style.translate = '';
		const r = item.getBoundingClientRect();
		item.style.translate = `${last.x - grab.x - r.left}px ${last.y - grab.y - r.top}px`;
	}

	const listen = (on: boolean) => {
		const toggle = (on ? window.addEventListener : window.removeEventListener).bind(window);
		toggle('pointermove', onMove as EventListener, true);
		toggle('pointerup', onUp as EventListener, true);
		toggle('pointercancel', onUp as EventListener, true);
		toggle('scroll', onScroll, true);
	};

	function reset() {
		clearTimeout(timer);
		timer = undefined;
		start = null;
		if (item) {
			item.style.translate = '';
			delete item.dataset.dragging;
			item = null;
		}
		listen(false);
	}

	function onDown(e: PointerEvent) {
		if (opts.disabled || start || (e.pointerType === 'mouse' && e.button !== 0)) return;
		const target = e.target as Element;
		const li = children().find((c) => c.contains(target));
		if (!li || (opts.handle ? !target.closest(opts.handle) : target.closest(IGNORED))) return;
		start = { x: e.clientX, y: e.clientY, id: e.pointerId };
		last = { x: e.clientX, y: e.clientY };
		listen(true);
		const lift = () => {
			if (!start) return;
			const r = li.getBoundingClientRect();
			grab = { x: start.x - r.left, y: start.y - r.top };
			item = li;
			li.dataset.dragging = '';
			haptic('tap');
		};
		if (opts.handle) lift();
		else timer = setTimeout(lift, opts.delay ?? 350);
	}

	function onMove(e: PointerEvent) {
		if (!start || e.pointerId !== start.id) return;
		last = { x: e.clientX, y: e.clientY };
		if (!item) {
			if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) reset();
			return;
		}
		e.preventDefault();
		place();
		const list = children();
		// Items still sliding into place are skipped: they would swap straight back
		const over = list.find((c) => {
			if (c === item || c.getAnimations().length) return false;
			const r = c.getBoundingClientRect();
			return last.x >= r.left && last.x <= r.right && last.y >= r.top && last.y <= r.bottom;
		});
		if (over) {
			opts.onmove(list.indexOf(item), list.indexOf(over));
			requestAnimationFrame(place);
		}
	}

	function onUp(e: PointerEvent) {
		if (!start || e.pointerId !== start.id) return;
		const dragged = item !== null;
		reset();
		if (!dragged) return;
		// The click that ends the drag does not open the work
		const swallow = (c: Event) => {
			c.preventDefault();
			c.stopPropagation();
		};
		node.addEventListener('click', swallow, { capture: true, once: true });
		setTimeout(() => node.removeEventListener('click', swallow, true), 400);
		opts.ondrop();
	}

	function onScroll() {
		if (!item) reset();
	}
	// While dragging, the page does not scroll under the finger (needs a non-passive listener)
	const onTouchMove = (e: TouchEvent) => {
		if (item) e.preventDefault();
	};
	// No context menu (Android long press, right click) or native link and image drag meanwhile
	const onBlock = (e: Event) => {
		if (start) e.preventDefault();
	};

	node.addEventListener('pointerdown', onDown);
	node.addEventListener('touchmove', onTouchMove, { passive: false });
	node.addEventListener('contextmenu', onBlock);
	node.addEventListener('dragstart', onBlock);
	return {
		update(next: SortableOptions) {
			opts = next;
			if (opts.disabled) reset();
		},
		destroy() {
			reset();
			node.removeEventListener('pointerdown', onDown);
			node.removeEventListener('touchmove', onTouchMove);
			node.removeEventListener('contextmenu', onBlock);
			node.removeEventListener('dragstart', onBlock);
		}
	};
}
