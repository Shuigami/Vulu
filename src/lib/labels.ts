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
export const toScale = (score: number, scale: number) => Math.round((score * scale) / 10) / 10;
export const fromScale = (value: number, scale: number) =>
	Math.min(100, Math.max(0, Math.round((value * 100) / scale)));

/** "Not interested any more" (#140): a crossed-out bell, 24×24 stroke path. */
export const BELL_OFF =
	'M13.7 21a2 2 0 0 1-3.4 0M18.6 13A17.9 17.9 0 0 1 18 8M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.3-5M2 2l20 20';
