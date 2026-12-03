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

/** Scores are stored out of 100 and shown in the user's scale (5, 10 or 100). */
export const toScale = (score: number, scale: number) => Math.round((score * scale) / 10) / 10;
export const fromScale = (value: number, scale: number) =>
	Math.min(100, Math.max(0, Math.round((value * 100) / scale)));
