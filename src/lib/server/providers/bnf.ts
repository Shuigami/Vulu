// BnF catalogue (French national library): every book published in France, translations with
// their original title, series and volume, page count, ISBN. SRU API, no key, UNIMARC records.
// https://api.bnf.fr/fr/api-sru-catalogue-general — a complement to Open Library (books.ts).
import { isbn13, isSeveral, titleKey, type BookSeries } from '../../book-titles';
import { createRateLimiter, fetchText, type Fetch, type RateLimiter } from './http';

const BASE = 'https://catalogue.bnf.fr/api/SRU';

/** One edition of the BnF catalogue. */
export type BnfRecord = {
	/** The record's ark name, e.g. "cb42440795q". */
	ark: string;
	isbn: string;
	title: string;
	/** The title it was translated from ("Miecz przeznaczenia"), null when not a translation. */
	originalTitle: string | null;
	/** Main author: "Sapkowski", "Andrzej Sapkowski". */
	surname: string;
	author: string;
	series: BookSeries | null;
	/** ISO 639-2, like Open Library ("fre"). */
	language: string | null;
	publisher: string | null;
	year: number | null;
	pages: number | null;
	summary: string | null;
};

const decode = (s: string) =>
	s
		.replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
		.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&')
		// MARC marks the article to skip when sorting with invisible control characters
		.replace(/[\u0080-\u009f]/g, '')
		.trim();

type Field = { tag: string; sub: (code: string) => string | null; all: (code: string) => string[] };

function fieldsOf(record: string): Field[] {
	return [
		...record.matchAll(/<mxc:datafield\b[^>]*\btag="(\d{3})"[^>]*>([\s\S]*?)<\/mxc:datafield>/g)
	].map(([, tag, body]) => {
		const subs = [
			...body.matchAll(/<mxc:subfield\b[^>]*\bcode="(.)"[^>]*>([\s\S]*?)<\/mxc:subfield>/g)
		].map(([, code, value]) => [code, decode(value)] as const);
		const all = (code: string) => subs.filter(([c, v]) => c === code && v).map(([, v]) => v);
		return { tag, all, sub: (code) => all(code)[0] ?? null };
	});
}

/** Records with an ISBN, an author and one title: sets of volumes and omnibuses are left out. */
export function parseRecords(xml: string): BnfRecord[] {
	const out: BnfRecord[] = [];
	for (const [record] of xml.matchAll(/<mxc:record\b[\s\S]*?<\/mxc:record>/g)) {
		const ark = /\bid="ark:\/12148\/(\w+)"/.exec(record)?.[1];
		const fields = fieldsOf(record);
		const first = (tag: string) => fields.find((f) => f.tag === tag);
		const isbn = fields
			.filter((f) => f.tag === '010' || f.tag === '073')
			.map((f) => isbn13(f.sub('a')))
			.find((i) => i);
		const titles = first('200')?.all('a') ?? [];
		const person = first('700') ?? first('701');
		const surname = person?.sub('a');
		if (!ark || !isbn || titles.length !== 1 || !surname || isSeveral(titles[0])) continue;
		const extent = first('215')?.sub('a') ?? '';
		if (/^\s*[2-9]\d*\s*vol/i.test(extent)) continue;
		const volume = fields.filter((f) => f.tag === '461').find((f) => f.sub('t') && f.sub('v'));
		const number = volume?.sub('v') ?? '';
		if (/\d\s*[-–&]\s*\d/.test(number)) continue; // "1-2": two volumes in one
		const published = fields.filter((f) => f.tag === '210' || f.tag === '214');
		const date = published.map((f) => f.sub('d')).find((d) => d) ?? '';
		const given = person?.sub('b');
		out.push({
			ark,
			isbn,
			title: titles[0],
			originalTitle: first('454')?.sub('t') ?? null,
			surname,
			author: [given, surname].filter(Boolean).join(' '),
			series: /^\d{1,3}$/.test(number)
				? { name: volume!.sub('t')!.replace(/[\s.]+$/, ''), number: Number(number) }
				: null,
			language: first('101')?.sub('a') ?? null,
			publisher: published.map((f) => f.sub('c')).find((c) => c) ?? null,
			year: Number(/\b(1[5-9]\d\d|20\d\d)\b/.exec(date)?.[0]) || null,
			pages: Number(/(\d{2,5})(?:-\[?\d+\]?)? p\b/.exec(extent)?.[1]) || null,
			summary: first('330')?.sub('a') ?? null
		});
	}
	return out;
}

/** The value seen most often, the first one on a tie. */
export function mostCommon<T>(values: T[], key: (v: T) => unknown = (v) => v): T | null {
	const counts = new Map<unknown, { value: T; n: number }>();
	for (const value of values) {
		const c = counts.get(key(value));
		if (c) c.n++;
		else counts.set(key(value), { value, n: 1 });
	}
	return (
		[...counts.values()].reduce<{ value: T; n: number } | null>(
			(best, c) => (!best || c.n > best.n ? c : best),
			null
		)?.value ?? null
	);
}

/** One book and its French editions. */
export type BnfWork = Omit<BnfRecord, 'ark' | 'isbn' | 'publisher' | 'language'> & {
	records: BnfRecord[];
};

/**
 * Editions gathered into books: the same author, and the same title or original title. Records
 * whose volume numbers differ stay apart, whatever their titles say.
 */
export function groupRecords(records: BnfRecord[]): BnfWork[] {
	const groups: { keys: Set<string>; number: number | null; records: BnfRecord[] }[] = [];
	for (const r of records) {
		const author = titleKey(r.surname);
		const keys = [r.title, r.originalTitle].flatMap((t) => (t ? [`${author}|${titleKey(t)}`] : []));
		const number = r.series?.number ?? null;
		const found = groups.filter(
			(g) =>
				keys.some((k) => g.keys.has(k)) &&
				(g.number === null || number === null || g.number === number)
		);
		const group = found[0] ?? { keys: new Set<string>(), number, records: [] };
		if (!found.length) groups.push(group);
		// A record sharing a title with one group and its original title with another joins them
		for (const other of found.slice(1)) {
			if (other.number !== null && group.number !== null && other.number !== group.number) continue;
			other.keys.forEach((k) => group.keys.add(k));
			group.records.push(...other.records);
			group.number ??= other.number;
			groups.splice(groups.indexOf(other), 1);
		}
		keys.forEach((k) => group.keys.add(k));
		group.number ??= number;
		group.records.push(r);
	}
	return groups.map(({ records: rs }) => {
		const french = rs.filter((r) => r.language === 'fre');
		const shown = french.length ? french : rs;
		const years = rs.flatMap((r) => (r.year ? [r.year] : []));
		const pages = shown.flatMap((r) => (r.pages ? [r.pages] : [])).sort((a, b) => a - b);
		return {
			title: mostCommon(
				shown.map((r) => r.title),
				titleKey
			)!,
			originalTitle:
				mostCommon(
					rs.flatMap((r) => (r.originalTitle ? [r.originalTitle] : [])),
					titleKey
				) ?? null,
			surname: rs[0].surname,
			author: rs[0].author,
			series:
				mostCommon(
					shown.flatMap((r) => (r.series ? [r.series] : [])),
					(s) => `${titleKey(s.name)}|${s.number}`
				) ?? null,
			year: years.length ? Math.min(...years) : null,
			pages: pages[Math.floor(pages.length / 2)] ?? null,
			// Some records lost their apostrophes ("d albâtre"): one that has them, if any
			summary:
				shown.find((r) => /['’]/.test(r.summary ?? ''))?.summary ??
				shown.find((r) => r.summary)?.summary ??
				null,
			records: rs
		};
	});
}

export function createBnfClient(opts: { fetch?: Fetch; limiter?: RateLimiter } = {}) {
	const fetch = opts.fetch ?? globalThis.fetch;
	const limiter = opts.limiter ?? createRateLimiter(60);
	/** The words of a search, without what the query language reads as syntax. */
	const clean = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

	async function query(cql: string, limit: number, timeoutMs: number) {
		const params = new URLSearchParams({
			version: '1.2',
			operation: 'searchRetrieve',
			query: cql,
			maximumRecords: String(limit)
		});
		return parseRecords(
			(await fetchText('bnf', `${BASE}?${params}`, { fetch, limiter, timeoutMs })) ?? ''
		);
	}
	return {
		/** Books matching free words: titles, original titles, series, authors. */
		async search(q: string, timeoutMs = 15_000) {
			const w = clean(q);
			// The catalogue takes about 0.1 s per record: few of them, someone is waiting
			return w ? query(`bib.anywhere all "${w}" and bib.doctype any "a"`, 30, timeoutMs) : [];
		},
		/** An author's editions of a title, in French or in the original, or of a whole series. */
		async byTitle(title: string, surname: string, timeoutMs = 25_000) {
			const [t, a] = [clean(title), clean(surname)];
			if (!t || !a) return [];
			return query(
				`bib.anywhere all "${t}" and bib.author all "${a}" and bib.doctype any "a"`,
				80,
				timeoutMs
			);
		},
		byIsbn: (isbn: string, timeoutMs = 15_000) => query(`bib.isbn any "${isbn}"`, 5, timeoutMs)
	};
}
export type BnfClient = ReturnType<typeof createBnfClient>;
