// Bottom sheets (<dialog> shown from the bottom on phones): dragged down, they follow the
// finger and close past a distance or on a quick flick; otherwise they spring back. An
// `expandable` sheet dragged up takes the whole screen (`data-expanded`, styled by the sheet);
// dragged down from there it shrinks back first.

/** Drags starting on these keep their own behaviour (typing, the stars, sliders). */
const IGNORED = 'input:not([data-haptic-overlay]), textarea, select, [data-no-swipe]';
/** Phones only: wider screens show a centred dialog (md breakpoint). */
const PHONE = '(max-width: 767.98px)';
const CLOSE_PX = 90;
const FLICK = 0.6; // px/ms

// While a sheet is open on a phone the page under it cannot scroll. Otherwise iOS, focusing a field
// again after the keyboard was closed, scrolls the page past the bottom of the layout viewport,
// where fixed elements (the sheet, its veil) are not drawn: the page shows under the keyboard.
// What iOS still shows below the layout viewport (behind the keyboard's floating bar) is the
// page's background: the root and the body take the sheet's colour, but only once a field is used
// (no keyboard before that), and gradually: at the opening it would show through the veil as a flash.
let locks = 0;
let lockedAt = 0;
function tintPage(color: string) {
	for (const { style } of [document.documentElement, document.body]) {
		style.transition = 'background-color 200ms';
		style.backgroundColor = color;
	}
}
/** Also for the quick add: sheets opened over it count on the same lock. */
export function lockPage() {
	if (locks++ > 0) return;
	lockedAt = scrollY;
	const body = document.body.style;
	body.position = 'fixed';
	body.top = `-${lockedAt}px`;
	body.left = body.right = '0';
	body.overflow = 'hidden';
}
export function unlockPage() {
	if (--locks > 0) return;
	locks = 0;
	const body = document.body.style;
	body.position = body.top = body.left = body.right = body.overflow = '';
	for (const { style } of [document.documentElement, document.body])
		style.transition = style.backgroundColor = '';
	scrollTo({ top: lockedAt, behavior: 'instant' });
}

type SheetOptions = {
	expandable?: boolean;
	/**
	 * The page is only fixed in place once a field is used; until then the finger just cannot move
	 * it. Fixing a scrolled page can show for a frame on iOS, where nothing darker covers it.
	 */
	lateLock?: boolean;
};

export function sheetdrag(dialog: HTMLDialogElement, options: SheetOptions = {}) {
	let start: { y: number; at: number; id: number } | null = null;
	let dy = 0;
	let up = 0;
	const expanded = () => dialog.hasAttribute('data-expanded');
	let dragging = false;
	const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

	function onDown(e: PointerEvent) {
		if (e.pointerType === 'mouse' || !e.isPrimary || !matchMedia(PHONE).matches) return;
		if ((e.target as Element | null)?.closest(IGNORED)) return;
		start = { y: e.clientY, at: e.timeStamp, id: e.pointerId };
		dy = up = 0;
		dragging = false;
	}
	function onMove(e: PointerEvent) {
		if (start?.id !== e.pointerId) return;
		dy = Math.max(0, e.clientY - start.y);
		up = Math.max(0, start.y - e.clientY);
		if (options.expandable && !expanded() && up >= 6) {
			// Up: the sheet stretches a little under the finger, then grows to the full screen
			dragging = true;
			dialog.style.transition = 'none';
			dialog.style.translate = `0 ${-Math.min(40, up / 3)}px`;
			return;
		}
		if (!dragging && dy < 6) return;
		dragging = true;
		dialog.style.transition = 'none';
		dialog.style.translate = `0 ${dy}px`;
	}
	function onUp(e: PointerEvent) {
		if (start?.id !== e.pointerId) return;
		const at = start.at;
		const speed = dy / Math.max(1, e.timeStamp - at);
		start = null;
		if (!dragging) return;
		dragging = false;
		const lift = up / Math.max(1, e.timeStamp - at);
		if (options.expandable && (up > 0 || expanded())) {
			const grow = !expanded() && e.type === 'pointerup' && (up > 60 || lift > FLICK);
			const shrink = expanded() && e.type === 'pointerup' && (dy > 60 || speed > FLICK);
			if (grow) dialog.setAttribute('data-expanded', '');
			if (shrink) dialog.removeAttribute('data-expanded');
			dialog.style.transition = reduced() ? '' : 'translate 220ms cubic-bezier(0.34, 1.4, 0.64, 1)';
			dialog.style.translate = '';
			setTimeout(() => (dialog.style.transition = ''), 220);
			return;
		}
		const close = e.type === 'pointerup' && (dy > CLOSE_PX || speed > FLICK);
		const ms = reduced() ? 0 : close ? 180 : 220;
		dialog.style.transition = `translate ${ms}ms ${close ? 'ease-in' : 'cubic-bezier(0.34, 1.4, 0.64, 1)'}`;
		dialog.style.translate = close ? '0 100%' : '';
		setTimeout(() => {
			if (close) dialog.close();
			dialog.style.transition = '';
			dialog.style.translate = '';
		}, ms);
	}
	// A drag is not a tap: the click that ends it does not reach a button
	function onClick(e: MouseEvent) {
		if (dy > 6 || up > 6) {
			e.preventDefault();
			e.stopPropagation();
			dy = up = 0;
		}
	}

	// The browser must not take the drag for a scroll, unless the sheet is taller than the screen
	// (then it scrolls, and is closed with its button or a tap outside). A sheet with a list that
	// scrolls inside it ([data-sheet-scroll]) keeps the default: iOS applies a `none` to everything
	// inside, list included; such a sheet gives its fixed parts `touch-action: pan-x` instead, so
	// vertical drags there still reach the sheet.
	const fit = () =>
		(dialog.style.touchAction =
			dialog.querySelector('[data-sheet-scroll]') || dialog.scrollHeight > dialog.clientHeight + 1
				? ''
				: 'none');
	const observer = new ResizeObserver(fit);
	observer.observe(dialog);

	// The on-screen keyboard covers the bottom of the layout viewport without resizing it (iOS,
	// Android Chrome): the sheet grows its bottom padding by the keyboard's height, so its
	// content sits right above the keyboard. The home-indicator padding is dropped: the keyboard
	// covers it. iOS settles the viewport late and unevenly (closing then reopening the keyboard
	// pans it): the sheet is measured again for a while after each change, and a shadow in its
	// own colour runs below it, so whatever shows between or under the keys is the sheet, never
	// the page.
	const vv = window.visualViewport;
	function aboveKeyboard() {
		if (!vv) return;
		const phone = matchMedia(PHONE).matches;
		const keyboard = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
		const up = keyboard > 40 && phone;
		dialog.style.setProperty('--sheet-pb', up ? `calc(1rem + ${keyboard}px)` : '');
		dialog.style.maxHeight = up ? `${innerHeight - Math.round(vv.offsetTop) - 8}px` : '';
		dialog.style.boxShadow = '';
		if (phone) {
			const { backgroundColor, boxShadow } = getComputedStyle(dialog);
			const below = `0 100vh 0 100vh ${backgroundColor}`;
			dialog.style.boxShadow = boxShadow === 'none' ? below : `${below}, ${boxShadow}`;
		}
	}
	let settle = 0;
	function remeasure() {
		aboveKeyboard();
		cancelAnimationFrame(settle);
		const until = performance.now() + 800;
		const tick = () => {
			aboveKeyboard();
			if (performance.now() < until) settle = requestAnimationFrame(tick);
		};
		settle = requestAnimationFrame(tick);
	}
	aboveKeyboard();
	let locked = false;
	/** A field of the sheet has the focus: its keyboard is up, or about to be. */
	function typing() {
		const field = document.activeElement;
		return (
			!!field?.matches('input:not([type="checkbox"], [type="radio"]), textarea') &&
			dialog.contains(field)
		);
	}
	function followOpen() {
		const lock =
			dialog.open && matchMedia(PHONE).matches && (locked || !options.lateLock || typing());
		if (lock !== locked) {
			locked = lock;
			if (lock) lockPage();
			else unlockPage();
		}
		if (locked && typing()) tintPage(getComputedStyle(dialog).backgroundColor);
	}
	/** Only a list that has more to show takes the finger's move. */
	function holdPage(e: TouchEvent) {
		const list = (e.target as Element).closest('[data-sheet-scroll]');
		if (!(list && list.scrollHeight > list.clientHeight) && e.cancelable) e.preventDefault();
	}
	const openObserver = new MutationObserver(followOpen);
	openObserver.observe(dialog, { attributes: true, attributeFilter: ['open'] });
	followOpen();
	vv?.addEventListener('resize', remeasure);
	vv?.addEventListener('scroll', remeasure);
	dialog.addEventListener('focusin', remeasure);
	dialog.addEventListener('focusin', followOpen);
	if (options.lateLock) dialog.addEventListener('touchmove', holdPage, { passive: false });
	dialog.addEventListener('focusout', remeasure);

	dialog.addEventListener('pointerdown', onDown);
	dialog.addEventListener('pointermove', onMove);
	dialog.addEventListener('pointerup', onUp);
	dialog.addEventListener('pointercancel', onUp);
	dialog.addEventListener('click', onClick, true);
	return {
		destroy() {
			observer.disconnect();
			cancelAnimationFrame(settle);
			openObserver.disconnect();
			if (locked) unlockPage();
			vv?.removeEventListener('resize', remeasure);
			vv?.removeEventListener('scroll', remeasure);
			dialog.removeEventListener('focusin', remeasure);
			dialog.removeEventListener('focusin', followOpen);
			dialog.removeEventListener('touchmove', holdPage);
			dialog.removeEventListener('focusout', remeasure);
			dialog.removeEventListener('pointerdown', onDown);
			dialog.removeEventListener('pointermove', onMove);
			dialog.removeEventListener('pointerup', onUp);
			dialog.removeEventListener('pointercancel', onUp);
			dialog.removeEventListener('click', onClick, true);
		}
	};
}
