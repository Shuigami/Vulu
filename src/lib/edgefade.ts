// A row scrolled sideways (`use:edgefade`) fades out on each side that has more beyond it, so
// it reads as scrollable. Nothing when everything fits (wide screens where the row wraps).

/** The mask for a row: a fade on the start side unless at the start, same for the end. */
export function fadeMask(scrollLeft: number, clientWidth: number, scrollWidth: number) {
	const start = scrollLeft > 2;
	const end = scrollLeft + clientWidth < scrollWidth - 2;
	if (!start && !end) return '';
	return `linear-gradient(to right, ${start ? 'transparent 0, #000 40px' : '#000 0'}, ${end ? '#000 calc(100% - 48px), transparent 100%' : '#000 100%'})`;
}

export function edgefade(node: HTMLElement) {
	const update = () => {
		const mask = fadeMask(node.scrollLeft, node.clientWidth, node.scrollWidth);
		node.style.maskImage = mask;
		node.style.webkitMaskImage = mask;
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
