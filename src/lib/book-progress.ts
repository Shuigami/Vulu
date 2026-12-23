// Where a reader is in a book, by page and by chapter (shared client/server). An entry counts in
// its own unit (`progress`) and keeps the other marker beside it (`progress_secondary`). One is
// only worked out from the other when the table of contents says where each chapter starts;
// otherwise each stays what the reader last gave.
import type { BookUnit, EntryStatus } from './labels';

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

export const isPlaced = (chapters: Chapter[] | null): chapters is { title: string; at: number }[] =>
	!!chapters?.length && chapters.every((c) => c.at !== null);

/** Chapters read once `page` pages of `pages` are; null when their places are unknown. */
export function chapterAt(page: number, pages: number | null, chapters: Chapter[] | null) {
	if (!pages || !isPlaced(chapters)) return null;
	if (page >= pages) return chapters.length;
	// The end of a chapter is where the next one starts (half a page of rounding allowed)
	const read = (page + 0.5) / pages;
	return chapters.filter((_, i) => i + 1 < chapters.length && chapters[i + 1].at <= read).length;
}

/** The page reached once `chapter` chapters are read; null when their places are unknown. */
export function pageAfter(chapter: number, pages: number | null, chapters: Chapter[] | null) {
	if (!pages || !isPlaced(chapters)) return null;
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

/**
 * The end of a chapter, said by the reader ("this is where my chapter ends") when no table of
 * contents places them: chapter `n` ends at page `end`. Sorted, `n` and `end` both increasing.
 */
export type ChapterMark = { n: number; end: number };
export const MARKS_MAX = 500;

/** Chapters read once `page` pages are, from the reader's marks; null without any. */
export function marksRead(page: number, marks: ChapterMark[] | null | undefined) {
	if (!marks?.length) return null;
	return marks.findLast((k) => k.end <= page)?.n ?? marks[0].n - 1;
}

/** The page where chapter `n` ends, when the reader marked it. */
export const markPage = (n: number, marks: ChapterMark[] | null | undefined) =>
	marks?.length && n <= 0 ? 0 : (marks?.find((k) => k.n === n)?.end ?? null);

/** From `i` on, the marks whose numbers follow each other, moved by `by`. */
function shift(marks: ChapterMark[], i: number, by: 1 | -1) {
	const out = marks.map((k) => ({ ...k }));
	for (let j = i; j < out.length; j++) {
		// A gap in the numbers was the reader's choice: what comes after it stays
		if (j > i && marks[j].n !== marks[j - 1].n + 1) break;
		out[j].n += by;
	}
	return out;
}

/** "My chapter ends here": chapter `n` ends at `page`, those marked after it move on by one. */
export function addMark(marks: ChapterMark[] | null, page: number, n: number): ChapterMark[] {
	const list = marks ?? [];
	if (page <= 0 || list.some((k) => k.end === page)) return list;
	const i = list.filter((k) => k.end < page).length;
	const after = list[i]?.n === n ? shift(list, i, 1) : list;
	return [...after.slice(0, i), { n, end: page }, ...after.slice(i)];
}

/** Takes a mark out: the chapters marked after it are one number lower. */
export function removeMark(marks: ChapterMark[] | null, n: number): ChapterMark[] {
	const list = marks ?? [];
	const i = list.findIndex((k) => k.n === n);
	if (i < 0) return list;
	const follows = list[i + 1]?.n === n + 1;
	return (follows ? shift(list, i + 1, -1) : list).filter((_, j) => j !== i);
}

/** "I finished chapter `n`" at `page`: the marks that say otherwise go. */
export function markRead(marks: ChapterMark[] | null, n: number, page: number): ChapterMark[] {
	const kept = (marks ?? []).filter((k) => (k.end < page ? k.n < n : k.end > page && k.n > n));
	if (n <= 0 || page <= 0) return kept;
	return [...kept, { n, end: page }].sort((a, b) => a.end - b.end);
}

/** "I am in chapter `n`" at `page`: every number moves with it; null when one would go below 1. */
export function renumber(marks: ChapterMark[] | null, n: number, page: number) {
	const by = n - 1 - (marksRead(page, marks) ?? n - 1);
	const out = (marks ?? []).map((k) => ({ n: k.n + by, end: k.end }));
	return n < 1 || out.some((k) => k.n < 1) ? null : out;
}

/** Marks carried to another edition's page count. */
export function rescaleMarks(marks: ChapterMark[] | null, from: number, to: number) {
	const out: ChapterMark[] = [];
	for (const k of marks ?? []) {
		const end = Math.max(1, Math.round((k.end * to) / from));
		if (end > (out.at(-1)?.end ?? 0)) out.push({ n: k.n, end });
	}
	return out.length ? out : null;
}

/** The chapter a page is in, from the table of contents, else the reader's marks and marker. */
export function chapterNow(e: {
	page: number;
	pages: number | null;
	chapters: Chapter[] | null;
	marks: ChapterMark[] | null | undefined;
	/** The chapters read as last given, when nothing places them. */
	marker: number;
}) {
	const placed = !!e.pages && isPlaced(e.chapters);
	const read = placed
		? chapterAt(e.page, e.pages, e.chapters)!
		: (marksRead(e.page, e.marks) ?? e.marker);
	const count = e.chapters?.length ?? null;
	const n = count ? Math.min(count, read + 1) : read + 1;
	return {
		/** The table of contents says where each chapter starts. */
		placed,
		read,
		/** The chapter being read, from 1. */
		n,
		count,
		title: e.chapters?.[n - 1]?.title ?? '',
		/** Where it starts: the end marked before it. */
		since: placed
			? pageAfter(n - 1, e.pages, e.chapters)
			: (e.marks?.findLast((k) => k.end <= e.page)?.end ?? null)
	};
}

/** Takes back a change of page or chapter: the entry as it was, and the events it logged. */
export type PlaceUndo = {
	state: {
		status: EntryStatus;
		progress: number;
		progressSecondary: number;
		bookUnit: BookUnit | null;
		totalUnitsOverride: number | null;
		chapterMarks: ChapterMark[] | null;
		startedOn: string | null;
		completedOn: string | null;
		completedPrecision: 'day' | 'month' | 'year' | 'unknown';
		completedAtRelease: boolean;
	};
	events: number[];
};
