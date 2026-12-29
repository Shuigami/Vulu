// Media types and statuses, score scale conversions (shared client/server). Their labels are in
// the dictionaries (src/lib/i18n).
export const MEDIA_TYPES = ['movie', 'tv', 'anime', 'manga', 'book'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

export const ENTRY_STATUSES = ['planned', 'in_progress', 'completed', 'paused', 'dropped'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export const isMediaType = (v: unknown): v is MediaType => MEDIA_TYPES.includes(v as MediaType);
export const isEntryStatus = (v: unknown): v is EntryStatus =>
	ENTRY_STATUSES.includes(v as EntryStatus);

/** Reactions to a feed event (#80), one per member. */
export const REACTIONS = ['❤️', '🔥', '😂', '😮', '👏'] as const;
export const COMMENT_MAX = 500;

export const RATING_SCALES = [5, 10, 100] as const;

/** Spoiler protection (#125): what unseen episodes hide. */
export const SPOILER_MODES = ['off', 'blur', 'titles'] as const;
export type SpoilerMode = (typeof SPOILER_MODES)[number];
export const isSpoilerMode = (v: unknown): v is SpoilerMode =>
	SPOILER_MODES.includes(v as SpoilerMode);

/** Scores are stored out of 100 and shown in the user's scale (5, 10 or 100). */
/** Books tracked by page (default) or by chapter (#167). */
export const BOOK_UNITS = ['pages', 'chapters'] as const;
export type BookUnit = (typeof BOOK_UNITS)[number];
export const isBookUnit = (v: unknown): v is BookUnit => BOOK_UNITS.includes(v as BookUnit);

/**
 * The type whose unit counts an entry's progress: a book tracked by chapter counts like a manga
 * (#167), so `m.unit[unitType(...)]`, the progress sheet's steps and the journal follow.
 */
export const unitType = (type: MediaType, bookUnit?: string | null): MediaType =>
	type === 'book' && bookUnit === 'chapters' ? 'manga' : type;

/**
 * An entry's total in its unit: the reader's (their edition's pages #85, their chapter count
 * #167), else the catalogue's: its pages, or for a book by chapter the length of its table of
 * contents (`chapters`). 0 in the override says "unknown": the reader went past the catalogue's.
 */
export const entryTotal = (
	e: { bookUnit?: string | null; totalUnitsOverride: number | null },
	catalogue: number | null,
	chapters: number | null = null
) => (e.totalUnitsOverride ?? (e.bookUnit === 'chapters' ? chapters : catalogue)) || null;

/**
 * Progress carried to another total (another unit #167, another edition #168): pro rata, rounded
 * down, the end staying the end; 0 when either total is unknown.
 */
export function rescale(progress: number, from: number | null, to: number | null) {
	if (!from || !to) return 0;
	if (progress >= from) return to;
	return Math.min(to, Math.floor((progress * to) / from));
}

export const toScale = (score: number, scale: number) => Math.round((score * scale) / 10) / 10;
export const fromScale = (value: number, scale: number) =>
	Math.min(100, Math.max(0, Math.round((value * 100) / scale)));

/** "Not interested any more" (#140): a crossed-out bell, 24×24 stroke path. */
export const BELL_OFF =
	'M13.7 21a2 2 0 0 1-3.4 0M18.6 13A17.9 17.9 0 0 1 18 8M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.3-5M2 2l20 20';

/** The services a library can be imported from, as they write their name. */
export const IMPORT_NAMES: Record<string, string> = {
	anilist: 'AniList',
	goodreads: 'Goodreads',
	letterboxd: 'Letterboxd',
	mal: 'MyAnimeList',
	trakt: 'Trakt',
	tvtime: 'TV Time'
};
