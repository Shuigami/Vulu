/** True while a provider suggestion is being imported (`search?/open`), before the redirect. */
export const opening = $state({ active: false });

let navigations = 0;

/** App layout, before every navigation: an import still running no longer opens its work (#148). */
export function navigationStarted() {
	navigations++;
	opening.active = false;
}

/**
 * Starts opening a provider suggestion. The returned check is true while the member has not gone
 * anywhere else since: only then is the imported work opened (#148). The import itself is kept.
 * `show`: the skeleton stands in meanwhile (not while swiping, the neighbour does).
 */
export function startOpening(show = true): () => boolean {
	const at = navigations;
	if (show) opening.active = true;
	return () => at === navigations;
}
