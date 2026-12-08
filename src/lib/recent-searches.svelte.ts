// Recent searches (#128): the last queries of this device, in localStorage (nothing on the
// server), offered by the empty search boxes (header search, quick add).
import { untrack } from 'svelte';

const KEY = 'vulu:recent-searches';
export const RECENT_MAX = 8;

/** The list kept on the device. */
export function readRecent(): string[] {
	try {
		const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		return Array.isArray(list)
			? list.filter((q) => typeof q === 'string').slice(0, RECENT_MAX)
			: [];
	} catch {
		return [];
	}
}

/**
 * Read once when the module loads in the browser (empty during server rendering): reading it
 * from a `$derived` would write state there, which Svelte refuses (the page would crash).
 */
export const recent = $state<{ list: string[] }>({
	list: typeof localStorage === 'undefined' ? [] : readRecent()
});

/** The list of this device. */
export const recentSearches = () => recent.list;

function save(list: string[]) {
	recent.list = list;
	try {
		localStorage.setItem(KEY, JSON.stringify(list));
	} catch {
		// Private mode or full storage: kept until the page reloads
	}
}

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/**
 * Puts a query first (once, whatever its case); the oldest beyond RECENT_MAX leave. Untracked:
 * called from effects, which must not re-run on the list it writes.
 */
export function rememberSearch(query: string) {
	const q = query.trim().slice(0, 200);
	if (q.length < 2) return;
	untrack(() => save([q, ...recentSearches().filter((x) => !same(x, q))].slice(0, RECENT_MAX)));
}

export const forgetSearch = (query: string) =>
	save(recentSearches().filter((x) => !same(x, query)));

export const clearSearches = () => save([]);
