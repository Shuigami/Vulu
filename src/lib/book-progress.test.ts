import { describe, expect, it } from 'vitest';
import {
	addMark,
	chapterAt,
	chapterNow,
	chaptersOf,
	markPage,
	markRead,
	marksRead,
	pageAfter,
	removeMark,
	renumber,
	rescaleMarks
} from './book-progress';

const four = [0, 0.25, 0.5, 0.75].map((at, i) => ({ title: `${i + 1}`, at }));

it('goes from a page to the chapters read, and back', () => {
	expect([0, 24, 25, 60, 99, 100].map((p) => chapterAt(p, 100, four))).toEqual([0, 0, 1, 2, 3, 4]);
	expect([0, 1, 3, 4, 9].map((c) => pageAfter(c, 100, four))).toEqual([0, 25, 75, 100, 100]);
	// Every chapter's end is that chapter read, whatever the rounding
	for (const pages of [97, 352, 469])
		for (let c = 0; c <= 4; c++) expect(chapterAt(pageAfter(c, pages, four)!, pages, four)).toBe(c);
});

it('guesses nothing without the places or the page count', () => {
	const names = four.map((c) => ({ ...c, at: null }));
	expect(chapterAt(50, 100, names)).toBeNull();
	expect(pageAfter(2, 100, names)).toBeNull();
	expect(pageAfter(2, null, four)).toBeNull();
	expect(chapterAt(5, 100, null)).toBeNull();
});

it("prefers the reader's own chapters, then their language", () => {
	const toc = { en: four, any: four.slice(0, 1) };
	expect(chaptersOf(null, toc, 'fr')).toBe(four);
	expect(chaptersOf(four.slice(0, 2), toc, 'fr')).toHaveLength(2);
	expect(chaptersOf(null, null)).toBeNull();
});

describe('chapter ends marked by the reader', () => {
	const marks = [
		{ n: 1, end: 22 },
		{ n: 2, end: 45 },
		{ n: 3, end: 70 }
	];

	it('counts the chapters read from the page', () => {
		expect(marksRead(10, marks)).toBe(0);
		expect(marksRead(22, marks)).toBe(1);
		expect(marksRead(300, marks)).toBe(3);
		expect(marksRead(10, [{ n: 5, end: 88 }])).toBe(4);
		expect(marksRead(10, [])).toBeNull();
		expect(markPage(2, marks)).toBe(45);
		expect(markPage(9, marks)).toBeNull();
	});

	it('adds an end, those after it moving on by one', () => {
		expect(addMark(marks, 88, 4).at(-1)).toEqual({ n: 4, end: 88 });
		expect(addMark(marks, 30, 2)).toEqual([
			{ n: 1, end: 22 },
			{ n: 2, end: 30 },
			{ n: 3, end: 45 },
			{ n: 4, end: 70 }
		]);
		// Twice on one page, or on none: nothing
		expect(addMark(marks, 45, 3)).toEqual(marks);
		expect(addMark(null, 0, 1)).toEqual([]);
	});

	it('takes one out, those after it moving back, up to a gap', () => {
		expect(removeMark(marks, 1)).toEqual([
			{ n: 1, end: 45 },
			{ n: 2, end: 70 }
		]);
		const gap = [
			{ n: 1, end: 22 },
			{ n: 5, end: 90 }
		];
		expect(removeMark(gap, 1)).toEqual([{ n: 5, end: 90 }]);
	});

	it('drops the marks that a chapter said read contradicts', () => {
		expect(markRead(marks, 2, 80)).toEqual([
			{ n: 1, end: 22 },
			{ n: 2, end: 80 }
		]);
		expect(markRead(marks, 5, 30)).toEqual([
			{ n: 1, end: 22 },
			{ n: 5, end: 30 }
		]);
	});

	it('renumbers them all, never below 1', () => {
		expect(renumber(marks, 6, 50)).toEqual([
			{ n: 4, end: 22 },
			{ n: 5, end: 45 },
			{ n: 6, end: 70 }
		]);
		expect(renumber(marks, 1, 50)).toBeNull();
		expect(renumber(null, 4, 50)).toEqual([]);
	});

	it('follows another edition’s page count', () => {
		expect(rescaleMarks(marks, 100, 200)?.map((k) => k.end)).toEqual([44, 90, 140]);
		expect(rescaleMarks(null, 100, 200)).toBeNull();
	});

	it('names the chapter being read', () => {
		const toc = ['One', 'Two', 'Three'].map((title, i) => ({ title, at: i / 4 }));
		const at = { page: 120, pages: 400, marker: 0 };
		expect(chapterNow({ ...at, chapters: toc, marks })).toMatchObject({
			placed: true,
			n: 2,
			count: 3,
			title: 'Two',
			since: 100
		});
		// Titles without places: the reader's marks place them
		const names = toc.map((c) => ({ ...c, at: null }));
		expect(chapterNow({ ...at, page: 50, chapters: names, marks })).toMatchObject({
			placed: false,
			n: 3,
			title: 'Three',
			since: 45
		});
		expect(chapterNow({ ...at, chapters: null, marks: null, marker: 6 })).toMatchObject({
			n: 7,
			since: null
		});
	});
});
