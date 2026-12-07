// Bars fixed above the tab bar on phones (the media and episode pages): their height is shared
// as --bar-h on the root, so the toasts sit right above whatever is at the bottom.

export function bottombar(bar: HTMLElement) {
	const root = document.documentElement;
	const measure = () => {
		const fixed = getComputedStyle(bar).position === 'fixed';
		root.style.setProperty('--bar-h', fixed ? `${bar.offsetHeight}px` : '0px');
	};
	const observer = new ResizeObserver(measure);
	observer.observe(bar);
	measure();
	return {
		destroy() {
			observer.disconnect();
			root.style.removeProperty('--bar-h');
		}
	};
}
