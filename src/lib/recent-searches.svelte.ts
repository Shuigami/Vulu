// Recent searches (#128): the last queries of this device, in localStorage (nothing on the
// server), offered by the empty search boxes (header search, quick add). Each keeps the type
// it was searched in (#169).
import { untrack } from 'svelte';
import { isMediaType, type MediaType } from './labels';

const KEY = 'vulu:recent-searches';
const TYPE_KEY = 'vulu:search-type';
export const RECENT_MAX = 8;

/** A query and the type it was limited to (null: every type). */
export type RecentSearch = { q: string; type: MediaType | null };

/** The list kept on the device; plain strings were stored before #169. */
export function readRecent(): RecentSearch[] {
	try {
		const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		return Array.isArray(list)
			? list
					.map((r) =>
						typeof r === 'string'
							? { q: r, type: null }
							: typeof r?.q === 'string'
								? { q: r.q, type: isMediaType(r.type) ? r.type : null }
								: null
					)
					.filter((r) => r !== null)
					.slice(0, RECENT_MAX)
			: [];
	} catch {
		return [];
	}
}

/**
 * Read once when the module loads in the browser (empty during server rendering): reading it
 * from a `$derived` would write state there, which Svelte refuses (the page would crash).
 */
export const recent = $state<{ list: RecentSearch[] }>({
	list: typeof localStorage === 'undefined' ? [] : readRecent()
});

/** The list of this device. */
export const recentSearches = () => recent.list;

function save(list: RecentSearch[]) {
	recent.list = list;
	try {
		localStorage.setItem(KEY, JSON.stringify(list));
	} catch {
		// Private mode or full storage: kept until the page reloads
	}
}

const same = (a: RecentSearch, b: RecentSearch) =>
	a.type === b.type && a.q.toLocaleLowerCase() === b.q.toLocaleLowerCase();

/**
 * Puts a query first (once per type, whatever its case); the oldest beyond RECENT_MAX leave.
 * Untracked: called from effects, which must not re-run on the list it writes.
 */
export function rememberSearch(query: string, type: MediaType | null = null) {
	const r = { q: query.trim().slice(0, 200), type };
	if (r.q.length < 2) return;
	untrack(() => save([r, ...recentSearches().filter((x) => !same(x, r))].slice(0, RECENT_MAX)));
}

export const forgetSearch = (r: RecentSearch) => save(recentSearches().filter((x) => !same(x, r)));

export const clearSearches = () => save([]);

/**
 * The type picked in the search box (#169), kept for the browser tab's session only: a "Books"
 * kept for good would surprise someone looking for a film days later. Null: every type.
 */
export const searchType = $state<{ value: MediaType | null }>({
	value: (() => {
		try {
			const t = sessionStorage.getItem(TYPE_KEY);
			return isMediaType(t) ? t : null;
		} catch {
			return null; // server rendering, or storage refused
		}
	})()
});

export function pickSearchType(type: MediaType | null) {
	searchType.value = type;
	try {
		if (type) sessionStorage.setItem(TYPE_KEY, type);
		else sessionStorage.removeItem(TYPE_KEY);
	} catch {
		// Kept until the page reloads
	}
}
