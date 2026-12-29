/** The library's filters as a query string: links, "load more", saved views. */
import type { EntryStatus, MediaType } from './labels';

export type LibraryQuery = {
	type?: MediaType | null;
	status?: EntryStatus | null;
	favorite?: boolean;
	muted?: boolean;
	/** Finished without a score. */
	unrated?: boolean;
	q?: string | null;
	genre?: string | null;
	length?: string | null;
	decade?: number | null;
	sort?: string | null;
};

/** Always in the same order, defaults left out: two equal filters give the same string. */
export function libraryQuery(f: LibraryQuery): string {
	const params = new URLSearchParams();
	if (f.type) params.set('type', f.type);
	if (f.status) params.set('status', f.status);
	if (f.favorite) params.set('fav', '');
	if (f.muted) params.set('muted', '');
	if (f.unrated) params.set('unrated', '');
	if (f.q) params.set('q', f.q);
	if (f.genre) params.set('genre', f.genre);
	if (f.length) params.set('length', f.length);
	if (f.decade) params.set('decade', String(f.decade));
	if (f.sort && f.sort !== 'updated') params.set('sort', f.sort);
	return params.toString();
}
