// Where a reader is in a book, by page and by chapter (shared client/server). An entry counts in
// its own unit (`progress`) and keeps the other marker beside it (`progress_secondary`). One is
// only worked out from the other when the table of contents says where each chapter starts;
// otherwise each stays what the reader last gave.
import type { BookUnit } from './labels';

/** A chapter: its title, and where it starts in the book (0 to 1) when known. */
export type Chapter = { title: string; at: number | null };
/** The chapters of a work, by language ("fr", "en", "any"): the same ones, translated. */
export type Toc = Record<string, Chapter[]>;

/** The chapters to show: those of the reader's own EPUB, else the work's in their language. */
export function chaptersOf(
	own: Chapter[] | null | undefined,
	toc: Toc | null | undefined,
	locale = 'fr'
): Chapter[] | null {
	if (own?.length) return own;
	if (!toc) return null;
	const list = [locale, 'en', 'fr', 'any'].map((l) => toc[l]).find((l) => l?.length);
	return list ?? null;
}

const placed = (chapters: Chapter[] | null): chapters is { title: string; at: number }[] =>
	!!chapters?.length && chapters.every((c) => c.at !== null);

/** Chapters read once `page` pages of `pages` are; null when their places are unknown. */
export function chapterAt(page: number, pages: number | null, chapters: Chapter[] | null) {
	if (!pages || !placed(chapters)) return null;
	if (page >= pages) return chapters.length;
	// The end of a chapter is where the next one starts (half a page of rounding allowed)
	const read = (page + 0.5) / pages;
	return chapters.filter((_, i) => i + 1 < chapters.length && chapters[i + 1].at <= read).length;
}

/** The page reached once `chapter` chapters are read; null when their places are unknown. */
export function pageAfter(chapter: number, pages: number | null, chapters: Chapter[] | null) {
	if (!pages || !placed(chapters)) return null;
	if (chapter <= 0) return 0;
	return chapter >= chapters.length ? pages : Math.round(chapters[chapter].at * pages);
}

type Place = {
	bookUnit: string | null;
	progress: number;
	progressSecondary: number;
};
/** Both markers by name, whichever the entry counts in. */
export const markers = (e: Place) =>
	e.bookUnit === 'chapters'
		? { chapter: e.progress, page: e.progressSecondary }
		: { page: e.progress, chapter: e.progressSecondary };

export const otherUnit = (unit: string | null | undefined): BookUnit =>
	unit === 'chapters' ? 'pages' : 'chapters';
