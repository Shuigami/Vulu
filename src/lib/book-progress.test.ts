import { expect, it } from 'vitest';
import { chapterAt, chaptersOf, pageAfter } from './book-progress';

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
