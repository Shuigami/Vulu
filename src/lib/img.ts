// Images hot-linked from provider CDNs can fail (dead cover, CDN error, offline): never show
// the browser's broken-image icon.

/** A 1×1 transparent GIF: keeps the element's box and background. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/**
 * True when the image has finished loading and has no pixels: it failed, or it is a CDN's 1×1
 * stand-in for a missing image (Open Library's covers, #185).
 */
export const isBroken = (img: HTMLImageElement) => {
	const src = img.getAttribute('src');
	return img.complete && img.naturalWidth <= 1 && !!src && !src.startsWith('data:');
};

/**
 * Calls `onfail` once if the image fails, including a failure that happened before
 * hydration (server-rendered pages start loading images before the script runs).
 */
export function onImageError(img: HTMLImageElement, onfail: () => void) {
	if (isBroken(img)) {
		onfail();
		return;
	}
	// A 1×1 stand-in loads fine: checked once loaded
	const onload = () => {
		if (isBroken(img)) onfail();
	};
	img.addEventListener('error', onfail, { once: true });
	img.addEventListener('load', onload);
	return {
		destroy: () => {
			img.removeEventListener('error', onfail);
			img.removeEventListener('load', onload);
		}
	};
}

/** Action: a failed image turns blank, so only its background (the tile) shows. */
export function blankOnError(img: HTMLImageElement) {
	return onImageError(img, () => {
		img.src = BLANK;
	});
}
