import type { EntryStatus } from '../../labels';
import type { BookEdition, MediaType, Provider, ProviderMedia } from '../providers/types';

export const IMPORT_SOURCES = [
	'anilist',
	'goodreads',
	'letterboxd',
	'mal',
	'trakt',
	'tvtime'
] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/** Library state carried over from the source service. */
export type ImportedEntry = {
	status: EntryStatus;
	progress: number;
	progressSecondary: number;
	score: number | null; // out of 100
	startedOn: string | null;
	completedOn: string | null;
	repeatCount: number;
	review: string | null;
	notes: string | null;
	/** Books (#168): the edition the source's ISBN names (Goodreads). */
	edition?: BookEdition | null;
};

/**
 * One row of an import, with one way to find its media: the media itself (AniList lists embed
 * it), a provider id (Trakt gives TMDB ids), a book lookup (Goodreads) or a title and year to
 * search (Letterboxd, TV Time).
 */
export type ImportItem = {
	label: string; // shown when the row cannot be matched
	type: MediaType;
	media?: ProviderMedia;
	ref?: { provider: Provider; externalId: string };
	lookup?: BookLookup;
	/** `alt`: another title to try; `tvdb`: the show's TVDB id, tried first (TV Time). */
	search?: { title: string; year: number | null; alt?: string; tvdb?: string };
	entry: ImportedEntry;
};

export type BookLookup = { isbn13?: string; isbn?: string; title: string; author?: string };

/**
 * A row no work was found for. `id`, `query` and the entry (score, dates, progress) are kept so it
 * can be attached to a work picked later (`match.ts`); rows stored before that have none of them.
 */
export type Unmatched = {
	label: string;
	type: MediaType;
	reason: string;
	id?: string;
	query?: string;
	entry?: ImportedEntry;
};

/** Why a file cannot be imported; the page shows the message of its code (`imports.errors`). */
export type ImportErrorCode =
	| 'goodreadsColumns'
	| 'malFormat'
	| 'malTooLarge'
	| 'zipUnreadable'
	| 'zipTooLarge'
	| 'letterboxdNoFiles'
	| 'tvtimeNoFiles';

export class ImportError extends Error {
	constructor(readonly code: ImportErrorCode) {
		super(code);
	}
}
