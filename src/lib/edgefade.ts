// A row scrolled sideways (`use:edgefade`) fades out on each side that has more beyond it, so
// it reads as scrollable. Nothing when everything fits (wide screens where the row wraps). The
// fade widths are animated custom properties (`.edge-fade` in layout.css).

/** Fade widths in pixels: on the start side unless at the start, same for the end. */
export function fadeWidths(scrollLeft: number, clientWidth: number, scrollWidth: number) {
	return {
		start: scrollLeft > 2 ? 40 : 0,
		end: scrollLeft + clientWidth < scrollWidth - 2 ? 48 : 0
	};
}

export function edgefade(node: HTMLElement) {
	node.classList.add('edge-fade');
	const update = () => {
		const { start, end } = fadeWidths(node.scrollLeft, node.clientWidth, node.scrollWidth);
		node.style.setProperty('--fade-start', `${start}px`);
		node.style.setProperty('--fade-end', `${end}px`);
	};
	// The row's width changes with the screen, its content with the items shown
	const resize = new ResizeObserver(update);
	resize.observe(node);
	const mutation = new MutationObserver(update);
	mutation.observe(node, { childList: true, subtree: true });
	node.addEventListener('scroll', update, { passive: true });
	update();
	return {
		destroy() {
			resize.disconnect();
			mutation.disconnect();
			node.removeEventListener('scroll', update);
		}
	};
}
