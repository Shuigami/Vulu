// The library page: its filters read from the URL, its pages, and the views a member saved (a
// filter combination under a name, `users.library_views`).
import { genreKeys } from '../genres';
import { eq } from 'drizzle-orm';
import type { Locale } from '../i18n';
import { isEntryStatus, isMediaType } from '../labels';
import { libraryQuery } from '../library-query';
import { dateFormat } from './calendar';
import type { Db } from './db';
import { users } from './db/schema';
import { withSeasons } from './episodes';
import {
	LIBRARY_LENGTHS,
	LIBRARY_SORTS,
	listEntries,
	type LibraryLength,
	type LibrarySort
} from './library';

export const LIBRARY_PAGE = 60;
export const VIEWS_MAX = 12;
export const VIEW_NAME_MAX = 30;

export type LibraryView = { name: string; query: string };

/** Unknown values are dropped, so a hand-written or old address still opens. */
export function readFilters(params: URLSearchParams) {
	const t = params.get('type');
	const s = params.get('status');
	const o = params.get('sort');
	const l = params.get('length');
	const d = params.get('decade');
	const genre = params.get('genre')?.slice(0, 60);
	return {
		type: isMediaType(t) ? t : undefined,
		status: isEntryStatus(s) ? s : undefined,
		sort: LIBRARY_SORTS.includes(o as LibrarySort) ? (o as LibrarySort) : 'updated',
		favorite: params.has('fav'),
		/** Works muted as "not interested" (#140). */
		muted: params.has('muted'),
		unrated: params.has('unrated'),
		q: params.get('q')?.trim().slice(0, 100) || undefined,
		// On the works themselves: a genre (an older address may hold a
		// provider's name for it), a length, a decade
		genre: genre ? genreKeys(genre)[0] : undefined,
		length: l && Object.hasOwn(LIBRARY_LENGTHS, l) ? (l as LibraryLength) : undefined,
		decade: d && /^\d{3}0$/.test(d) ? Number(d) : undefined
	};
}
export type LibraryFilters = ReturnType<typeof readFilters>;

/** `listEntries`' filters from the page's. */
export const entryFilters = ({ muted, ...f }: LibraryFilters) => ({
	...f,
	notInterested: muted || undefined
});

/** One page of the library, from 1, and the count over all of them. */
export async function libraryPage(
	db: Db,
	userId: string,
	filters: LibraryFilters,
	page: number,
	locale: Locale
) {
	const rows = await listEntries(db, userId, {
		...entryFilters(filters),
		limit: LIBRARY_PAGE,
		offset: (page - 1) * LIBRARY_PAGE
	});
	const day = dateFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
	return {
		// Past the last page no row carries the count: the page then shows its empty state
		total: rows[0]?.total ?? 0,
		entries: (await withSeasons(db, rows, locale)).map(({ updatedAt, ...e }) => ({
			...e,
			activity: day.format(updatedAt)
		}))
	};
}

export async function libraryViews(db: Db, userId: string): Promise<LibraryView[]> {
	const [row] = await db
		.select({ views: users.libraryViews })
		.from(users)
		.where(eq(users.id, userId));
	return row?.views ?? [];
}

const change = (db: Db, userId: string, edit: (views: LibraryView[]) => LibraryView[] | null) =>
	db.transaction(async (tx) => {
		const [row] = await tx
			.select({ views: users.libraryViews })
			.from(users)
			.where(eq(users.id, userId))
			.for('update');
		const views = row && edit(row.views);
		if (!views) return false;
		await tx.update(users).set({ libraryViews: views }).where(eq(users.id, userId));
		return true;
	});

/**
 * Saves the filters under `name`; the same name (case aside) is replaced. false: no name, no
 * filter, or `VIEWS_MAX` views already.
 */
export async function saveLibraryView(db: Db, userId: string, name: string, query: string) {
	const clean = name.trim().replace(/\s+/g, ' ').slice(0, VIEW_NAME_MAX);
	const canonical = libraryQuery(readFilters(new URLSearchParams(query)));
	if (!clean || !canonical) return false;
	return change(db, userId, (views) => {
		const at = views.findIndex((v) => v.name.toLowerCase() === clean.toLowerCase());
		const view = { name: clean, query: canonical };
		if (at >= 0) return views.with(at, view);
		return views.length < VIEWS_MAX ? [...views, view] : null;
	});
}

export const deleteLibraryView = (db: Db, userId: string, name: string) =>
	change(db, userId, (views) => views.filter((v) => v.name !== name));
