// The chapters of a book from the tables of contents its editions have on Open Library. Few do,
// and they are typed by hand ("2. The Vanishing Glass --", "Title page", "Part one"): the count
// most editions agree on wins, then the titles in the reader's languages.
import { APPARATUS, cleanChapter as clean } from '../../chapter-titles';
import type { EditionDetails } from './openlibrary';
import type { Chapter, Toc } from './types';

const LANGUAGE: Record<string, string> = { fre: 'fr', eng: 'en' };
/** Said to be in a language the interface does not have ("und" and "mul" say nothing). */
const isForeign = (code: string | null) => !!code && !LANGUAGE[code] && !/^(und|mul)$/.test(code);

/** Fewer entries than this are parts, not chapters. */
const CHAPTERS_MIN = 5;

export function bestToc(tocs: EditionDetails['tocs']): Toc | null {
	const lists = tocs.flatMap(({ language, rows, pages }) => {
		const foreign = isForeign(language);
		const kept = rows.filter((r) => !APPARATUS.test(r.title));
		// Bare numbers are no titles, but still a count of chapters; nor are titles in a language the
		// reader did not ask for (a Polish edition is often the only one with its contents typed)
		const chapters: Chapter[] = kept.map((r) => ({
			title: foreign ? '' : clean(r.title),
			at: r.page && pages && r.page <= pages ? (r.page - 1) / pages : null
		}));
		if (chapters.length < CHAPTERS_MIN) return [];
		// Positions only when every chapter has one, in order
		const ordered = chapters.every(
			(c, i) => c.at !== null && (i === 0 || c.at >= chapters[i - 1].at!)
		);
		return [
			{
				language: (language && LANGUAGE[language]) ?? null,
				chapters: ordered ? chapters : chapters.map((c) => ({ ...c, at: null })),
				ordered,
				foreign
			}
		];
	});
	if (!lists.length) return null;
	const votes = Map.groupBy(lists, (l) => l.chapters.length);
	const score = ([count, group]: [number, typeof lists]) => [
		group.length,
		+group.some((l) => l.language),
		count
	];
	const [, chosen] = [...votes].reduce((best, v) => {
		const [a, b] = [score(v), score(best)];
		const at = a.findIndex((n, i) => n !== b[i]);
		return at >= 0 && a[at] > b[at] ? v : best;
	});
	const positions = chosen.find((l) => l.ordered)?.chapters;
	const toc: Toc = {};
	// Nameless ones last: they never hide titles in an unknown language
	for (const l of chosen.toSorted((a, b) => +a.foreign - +b.foreign)) {
		const named = l.chapters.filter((c) => c.title).length;
		const lang = l.language ?? 'any';
		if (named < l.chapters.length / 2 && toc[lang]) continue;
		toc[lang] ??= l.chapters.map((c, i) => ({ ...c, at: c.at ?? positions?.[i].at ?? null }));
	}
	return toc;
}
