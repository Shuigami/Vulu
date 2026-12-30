// Books: Open Library, completed by the BnF for everything published in France. Open Library
// often files a translation or a volume as a work of its own ("Sorceleur, T2"), apart from the
// book it is (Miecz przeznaczenia, 28 editions). This client gathers them: one work per book, all
// its languages, whatever record it was found by. Same `ProviderClient` as the others.
import {
	hasAuthor,
	hasWords,
	isbn13,
	isSeveral,
	parseTitle,
	seriesKey,
	surnameOf,
	titleKey,
	type BookSeries
} from '../../book-titles';
import { groupRecords, mostCommon, type BnfClient, type BnfRecord, type BnfWork } from './bnf';
import {
	editionOrder,
	openLibraryCover,
	type EditionDetails,
	type OpenLibraryClient,
	type OpenLibraryDoc
} from './openlibrary';
import { bestToc } from './toc';
import {
	newestFirst,
	uniqueTitles,
	type BookEdition,
	type ProviderClient,
	type ProviderMedia,
	type RelatedResult,
	type SearchResult
} from './types';

/** Bumped when stored books miss something this client gathers (`staleCredits`). */
export const BOOKS_VERSION = 2;

/** ISO 639-2 codes of the interface's languages. */
const LANGUAGES = { fr: 'fre', en: 'eng' } as const;
/** French publishers' ISBN groups: an edition without a language is French when its ISBN is. */
const isFrenchIsbn = (isbn: string) => /^(9782|97910)/.test(isbn);
const isbnImage = (isbn: string) =>
	`https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;

/** ISBNs kept on a work: enough to recognise a French edition without asking again. */
const ISBNS_MAX = 60;
const TITLES_MAX = 80;

/** What two records of the same book have in common. */
type Identity = { keys: Set<string>; isbns: Set<string>; number: number | null };

const sameNumber = (a: number | null, b: number | null) => a === null || b === null || a === b;

/** Whether an Open Library work is the book `id` describes (same author, checked by the caller). */
export function isSameBook(doc: OpenLibraryDoc, id: Identity) {
	const own = parseTitle(doc.title);
	const edition = doc.edition && parseTitle(doc.edition.title, doc.edition.subtitle);
	if (isSeveral(doc.title) || (doc.edition && isSeveral(doc.edition.title))) return false;
	if (!sameNumber(own.series?.number ?? edition?.series?.number ?? null, id.number)) return false;
	if (id.keys.has(titleKey(own.title))) return true;
	// The index's pick speaks for a small record; a big one is judged on its own title
	if (doc.editionCount > 3) return false;
	return (
		(!!edition && id.keys.has(titleKey(edition.title))) || doc.isbns.some((i) => id.isbns.has(i))
	);
}

/** Search answers of both catalogues as one list, each book once (Open Library's order first). */
export function mergeResults(
	query: string,
	docs: OpenLibraryDoc[],
	works: BnfWork[],
	language: keyof typeof LANGUAGES
): SearchResult[] {
	type Group = { docs: OpenLibraryDoc[]; works: BnfWork[]; id: Identity; authors: string[] };
	const groups: Group[] = [];
	const wanted = titleKey(query);
	const identityOf = (d: OpenLibraryDoc) => {
		const own = parseTitle(d.title);
		const edition = d.edition && parseTitle(d.edition.title, d.edition.subtitle);
		return {
			keys: new Set([own.title, edition?.title].flatMap((t) => (t ? [titleKey(t)] : []))),
			isbns: new Set(d.isbns),
			number: own.series?.number ?? edition?.series?.number ?? null
		};
	};
	const add = (id: Identity, authors: string[], part: Partial<Group>) => {
		const found = groups.filter(
			(g) =>
				sameNumber(g.id.number, id.number) &&
				// Without an author, only a numbered volume of the same title is sure enough
				(g.authors.length && authors.length
					? g.authors.some((a) => hasAuthor(authors, surnameOf(a)))
					: g.id.number !== null && id.number !== null) &&
				([...id.keys].some((k) => g.id.keys.has(k)) || [...id.isbns].some((i) => g.id.isbns.has(i)))
		);
		const group = found[0] ?? { docs: [], works: [], id, authors };
		if (!found.length) groups.push(group);
		// A French title joined to one record and its original title to another: they are one book
		for (const other of found.slice(1)) {
			if (!sameNumber(group.id.number, other.id.number)) continue;
			group.docs.push(...other.docs);
			group.works.push(...other.works);
			join(group.id, other.id);
			groups.splice(groups.indexOf(other), 1);
		}
		join(group.id, id);
		if (!group.authors.length) group.authors = authors;
		group.docs.push(...(part.docs ?? []));
		group.works.push(...(part.works ?? []));
	};
	const join = (a: Identity, b: Identity) => {
		b.keys.forEach((k) => a.keys.add(k));
		b.isbns.forEach((i) => a.isbns.add(i));
		a.number ??= b.number;
	};
	// Records without editions are leftovers of Open Library's own merges
	for (const d of docs) if (d.editionCount) add(identityOf(d), d.authors, { docs: [d] });
	for (const w of works)
		add(
			{
				keys: new Set([w.title, w.originalTitle].flatMap((t) => (t ? [titleKey(t)] : []))),
				isbns: new Set(w.records.map((r) => r.isbn)),
				number: w.series?.number ?? null
			},
			[w.author],
			{ works: [w] }
		);

	return groups.map(({ docs: ds, works: ws, id, authors }) => {
		const main = ds.reduce<OpenLibraryDoc | null>(
			(best, d) => (!best || d.editionCount > best.editionCount ? d : best),
			null
		);
		const work = ws.find((w) => w.records.some((r) => r.language === 'fre')) ?? null;
		const own = main && parseTitle(main.title);
		// The edition in the page's language, or the one the words searched for name
		const spoken =
			ds.find(
				(d) =>
					d.edition &&
					(d.edition.languages.includes(LANGUAGES[language]) ||
						(titleKey(parseTitle(d.edition.title, d.edition.subtitle).title).includes(wanted) &&
							!titleKey(main!.title).includes(wanted)) ||
						d.editionCount === 1)
				// Neither French nor searched by that name: English rather than "Miecz przeznaczenia"
			)?.edition ?? ds.find((d) => d.edition?.languages.includes('eng'))?.edition;
		const edition = spoken && parseTitle(spoken.title, spoken.subtitle);
		const title =
			(language === 'fr' && work?.title) || edition?.title || own?.title || ws[0]?.title || '';
		const isbn = ws[0]?.records[0].isbn;
		const years = [...ds.map((d) => d.year), ...ws.map((w) => w.year)].filter((y) => y !== null);
		return {
			provider: main ? ('openlibrary' as const) : ('isbn13' as const),
			externalId: main?.workId ?? isbn!,
			type: 'book' as const,
			title,
			originalTitle: ws.find((w) => w.originalTitle)?.originalTitle ?? null,
			year: years.length ? Math.min(...years) : null,
			votes: ds.reduce((n, d) => n + (d.votes ?? 0), 0),
			posterUrl:
				openLibraryCover(spoken?.cover ?? main?.cover ?? null) ?? (isbn ? isbnImage(isbn) : null),
			isAdult: false,
			authors: main?.authors.length ? main.authors : authors,
			series: work?.series ?? edition?.series ?? own?.series ?? null,
			aliases: [
				...ds.map((d) => `openlibrary:${d.workId}`),
				// The BnF's first: a book with many editions has more ISBNs than are kept
				...[...new Set([...ws.flatMap((w) => w.records.map((r) => r.isbn)), ...id.isbns])]
					.slice(0, 30)
					.map((i) => `isbn13:${i}`)
			]
		};
	});
}

/** The title most editions in a language carry, told apart from its series. */
function titleIn(details: EditionDetails, language: string | null) {
	const parsed = details.titles
		.filter((t) => t.language === language)
		.map((t) => parseTitle(t.title, t.subtitle));
	return mostCommon(parsed, (t) => titleKey(t.title));
}

export function createBooksClient(
	ol: OpenLibraryClient,
	bnf: BnfClient,
	language: keyof typeof LANGUAGES = 'fr'
): ProviderClient {
	/** The BnF's book that is the one described, among an answer's. */
	const pick = (records: BnfRecord[], id: Identity) =>
		groupRecords(records)
			.filter((w) => sameNumber(w.series?.number ?? null, id.number))
			.map((w) => ({
				w,
				byIsbn: w.records.some((r) => id.isbns.has(r.isbn)),
				byTitle: [w.title, w.originalTitle].some((t) => t && id.keys.has(titleKey(t)))
			}))
			.filter((x) => x.byIsbn || x.byTitle)
			.sort((a, b) => +b.byTitle - +a.byTitle || b.w.records.length - a.w.records.length)[0]?.w ??
		null;

	/** Whether a French publisher cut the original book into several volumes, `work` being one. */
	async function isSplit(work: BnfWork) {
		const original = titleKey(work.originalTitle!);
		return groupRecords(await bnf.byTitle(work.originalTitle!, work.surname)).some(
			(w) =>
				w.originalTitle &&
				titleKey(w.originalTitle) === original &&
				w.series &&
				w.series.number !== work.series!.number &&
				titleKey(w.title) !== titleKey(work.title)
		);
	}

	/** A book of Open Library with everything both catalogues know of it. */
	async function gather(workId: string, isbn: string | null, known: BnfRecord[]) {
		const [first, firstDetails] = await Promise.all([ol.get(workId), ol.editionDetails(workId)]);
		if (!first) return null;
		let [base, details] = [first, firstDetails];
		const authors = (base.media.extra?.authors as string[] | undefined) ?? [];
		const author = authors[0] ?? null;
		const surname = author && surnameOf(author);

		// Titles that speak for the book: its own, the usual one of each language, and every one of a
		// small record (a stray title among many editions would drag another book in)
		const identity = (p: ProviderMedia, d: EditionDetails): Identity => {
			const own = parseTitle(p.media.title);
			const all = d.titles.map((t) => parseTitle(t.title, t.subtitle));
			const byLanguage = [...new Set(d.titles.map((t) => t.language))].flatMap((l) =>
				l ? (titleIn(d, l)?.title ?? []) : []
			);
			const titles = [
				own.title,
				...byLanguage,
				...(all.length <= 3 ? all.map((t) => t.title) : [])
			];
			return {
				keys: new Set(titles.filter((t) => !isSeveral(t)).map(titleKey)),
				isbns: new Set([...d.isbns.map((i) => i.isbn), ...(isbn ? [isbn] : [])]),
				number: own.series?.number ?? mostCommon(all.flatMap((t) => t.series?.number ?? []))
			};
		};
		const id = identity(base, details);

		let work: BnfWork | null = known.length ? pick(known, id) : null;
		let complete = true;
		if (surname) {
			try {
				const frenchIsbn = details.isbns.find((i) => isFrenchIsbn(i.isbn))?.isbn;
				const french = titleIn(details, 'fre')?.title;
				if (!work && !french && frenchIsbn) work = pick(await bnf.byIsbn(frenchIsbn), id);
				// All its French editions, by the French title, else by the one it was translated from
				const asked = work?.title ?? french ?? parseTitle(base.media.title).title;
				work = pick(await bnf.byTitle(asked, surname), id) ?? work;
				if (work?.originalTitle && work.series && (await isSplit(work))) {
					// "Royal Assassin" became two French volumes: each its own book, and neither is it
					const own = work.title && id.keys.has(titleKey(work.title));
					if (own || work.records.some((r) => id.isbns.has(r.isbn)))
						work = { ...work, originalTitle: null };
					else work = null;
				}
			} catch (err) {
				console.warn(`[books] BnF for ${workId} failed`, err);
				complete = false;
			}
		}
		for (const t of [work?.title, work?.originalTitle]) if (t) id.keys.add(titleKey(t));
		work?.records.forEach((r) => id.isbns.add(r.isbn));
		id.number ??= work?.series?.number ?? null;

		// The same book under other records of its author; the one with the most editions stands
		const authorKey = (base.media.extra?.credits as { crew?: { id?: string }[] } | undefined)
			?.crew?.[0]?.id;
		const ownId = base.externalIds[0].externalId;
		const same = authorKey
			? (await ol.authorWorks(authorKey)).filter((d) => d.workId === ownId || isSameBook(d, id))
			: [];
		const main = same.reduce<OpenLibraryDoc | null>(
			(best, d) => (!best || d.editionCount > best.editionCount ? d : best),
			null
		);
		if (main && main.workId !== ownId) {
			const [other, otherDetails] = await Promise.all([
				ol.get(main.workId),
				ol.editionDetails(main.workId)
			]);
			if (other) {
				base = other;
				details = {
					titles: [...otherDetails.titles, ...firstDetails.titles],
					isbns: [...otherDetails.isbns, ...firstDetails.isbns],
					tocs: [...otherDetails.tocs, ...firstDetails.tocs]
				};
			}
		}
		return assemble(base, details, work, {
			workIds: [workId, ownId, ...same.map((d) => d.workId)],
			isbn,
			complete
		});
	}

	function assemble(
		base: ProviderMedia,
		details: EditionDetails,
		work: BnfWork | null,
		found: { workIds: string[]; isbn: string | null; complete: boolean }
	): ProviderMedia {
		const french = titleIn(details, 'fre');
		const english = titleIn(details, 'eng');
		const own = parseTitle(base.media.title);
		const frenchWork = work?.records.some((r) => r.language === 'fre') ? work : null;
		// A small record often says no language: its edition's own title over the record's ("Sorceleur, T2")
		const untold = details.titles.length <= 3 ? titleIn(details, null) : null;
		const frTitle = frenchWork?.title ?? french?.title ?? untold?.title ?? english?.title;
		const series =
			frenchWork?.series ?? french?.series ?? untold?.series ?? english?.series ?? own.series;
		const toc = bestToc(details.tocs);
		const isbns = [
			...(found.isbn ? [found.isbn] : []),
			...(work?.records.map((r) => r.isbn) ?? []),
			...details.isbns.filter((i) => isFrenchIsbn(i.isbn)).map((i) => i.isbn)
		];
		const primary = base.externalIds[0];
		const ids = [
			primary,
			...found.workIds.map((externalId) => ({ provider: 'openlibrary' as const, externalId })),
			...[...new Set(isbns)]
				.slice(0, ISBNS_MAX)
				.map((externalId) => ({ provider: 'isbn13' as const, externalId }))
		];
		return {
			...base,
			media: {
				...base.media,
				title: own.title,
				originalTitle: work?.originalTitle ?? null,
				totalUnits: base.media.totalUnits ?? work?.pages ?? null,
				extra: {
					...base.media.extra,
					i18n: {
						fr: {
							...(frTitle && { title: frTitle }),
							...(frenchWork?.summary && { overview: frenchWork.summary })
						},
						en: { ...(english && { title: english.title }) }
					},
					series,
					toc,
					...(found.complete && { books: BOOKS_VERSION })
				}
			},
			externalIds: ids.filter(
				(a, i) =>
					ids.findIndex((b) => a.provider === b.provider && a.externalId === b.externalId) === i
			),
			titles: uniqueTitles([
				{ title: own.title, locale: null },
				{ title: base.media.title, locale: null },
				{ title: work?.originalTitle, locale: null },
				{ title: frTitle, locale: 'fr' },
				{ title: english?.title, locale: 'en' },
				...(work?.records.map((r) => ({ title: r.title, locale: 'fr' })) ?? []),
				// A volume is also searched by its series
				...(series ? [{ title: `${series.name} ${series.number}`, locale: null }] : []),
				...details.titles.map((t) => ({
					title: parseTitle(t.title, t.subtitle).title,
					locale: null
				}))
			]).slice(0, TITLES_MAX)
		};
	}

	/** A book only the BnF knows: a work of its own, under its ISBNs. */
	function fromBnf(work: BnfWork, isbn: string, complete = true): ProviderMedia {
		const crew = [{ name: work.author, image: null, roles: ['author' as const] }];
		return assemble(
			{
				media: {
					type: 'book',
					title: work.title,
					overview: work.summary,
					status: 'finished',
					startDate: work.year ? `${work.year}-01-01` : null,
					posterUrl: null,
					totalUnits: work.pages,
					extra: {
						authors: [work.author],
						credits: { v: 2, crew, cast: [] },
						ratings: []
					}
				},
				externalIds: [{ provider: 'isbn13', externalId: isbn }],
				titles: []
			},
			{ titles: [], isbns: [], tocs: [] },
			work,
			{ workIds: [], isbn, complete }
		);
	}

	/** What Open Library's record alone says: enough to open the page, gathered right after. */
	async function open(id: string, isbn: string | null = null): Promise<ProviderMedia | null> {
		const [base, details] = await Promise.all([
			ol.get(id, 'book', { quick: true }),
			ol.editionDetails(id, true)
		]);
		if (!base) return null;
		const found = { workIds: [], isbn, complete: false };
		return { ...assemble(base, details, null, found), brief: true };
	}

	async function byIsbn(isbn: string, quick = false): Promise<ProviderMedia | null> {
		const french = bnf.byIsbn(isbn).catch(() => []);
		const doc = (await ol.searchWorks(`isbn:${isbn}`, language)).find((d) => d.editionCount);
		// Someone is waiting: what the BnF adds is gathered right after
		if (doc && quick) return open(doc.workId, isbn);
		const records = await french;
		if (doc) return gather(doc.workId, isbn, records);
		const record = records[0];
		if (!record) return null;
		if (quick) {
			const media = fromBnf(groupRecords([record])[0], isbn, false);
			return {
				...media,
				media: { ...media.media, posterUrl: await ol.isbnCover(isbn) },
				brief: true
			};
		}
		// Unknown edition of a book Open Library may have under its original title
		const work =
			groupRecords(await bnf.byTitle(record.title, record.surname).catch(() => records)).find((w) =>
				w.records.some((r) => r.isbn === isbn)
			) ?? groupRecords([record])[0];
		const id: Identity = {
			keys: new Set([work.title, work.originalTitle].flatMap((t) => (t ? [titleKey(t)] : []))),
			isbns: new Set(work.records.map((r) => r.isbn)),
			number: work.series?.number ?? null
		};
		for (const title of [work.originalTitle, work.title]) {
			if (!title) continue;
			const words = title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
			const found = (await ol.searchWorks(`${words} author:(${work.surname})`, language))
				.filter((d) => d.editionCount && hasAuthor(d.authors, work.surname) && isSameBook(d, id))
				.sort((a, b) => b.editionCount - a.editionCount)[0];
			if (found) return gather(found.workId, isbn, work.records);
		}
		const cover = await ol.isbnCover(isbn);
		const media = fromBnf(work, isbn);
		return { ...media, media: { ...media.media, posterUrl: cover } };
	}

	// The quick answer and the full one both want Open Library's: asked once
	const asked = new Map<string, Promise<OpenLibraryDoc[]>>();
	function searchWorks(q: string) {
		const known = asked.get(q);
		if (known) return known;
		const docs = ol.searchWorks(q, language, 8000);
		asked.set(q, docs);
		docs.catch(() => asked.delete(q));
		setTimeout(() => asked.delete(q), 60_000).unref();
		return docs;
	}

	return {
		types: ['book'],
		trending: ol.trending,
		classics: async () =>
			mergeResults('', await ol.mostRead(LANGUAGES[language], language), [], language),
		person: ol.person,

		// Both catalogues side by side; a failure of one leaves the other's answer, marked so it is
		// not kept in the cache
		async search(q, _type, { quick = false } = {}) {
			const isbn = isbn13(q);
			const works = searchWorks(isbn ? `isbn:${isbn}` : q);
			if (quick) return mergeResults(q, await works, [], language);
			const [docs, records] = await Promise.allSettled([
				works,
				isbn ? bnf.byIsbn(isbn, 12_000) : bnf.search(q, 12_000)
			]);
			if (docs.status === 'rejected' && !(records.status === 'fulfilled' && records.value.length))
				throw docs.reason;
			const results = mergeResults(
				q,
				docs.status === 'fulfilled' ? docs.value : [],
				// The BnF also looks in summaries and notes: only books the words name
				(records.status === 'fulfilled' ? groupRecords(records.value) : [])
					.filter((w) => isbn || hasWords(q, [w.title, w.originalTitle, w.series?.name, w.author]))
					.slice(0, 25),
				language
			);
			const partial = docs.status === 'rejected' || records.status === 'rejected';
			return partial ? Object.assign(results, { partial }) : results;
		},

		get: (id, _type, { quick = false } = {}) =>
			isbn13(id) ? byIsbn(id, quick) : quick ? open(id) : gather(id, null, []),

		// Imports: Open Library alone (one request a row), the BnF for the ISBNs it does not have.
		// The rest is gathered by the worker's backfill.
		async lookup(book) {
			const found = await ol.lookup(book);
			if (found) return { ...found, brief: true };
			const isbn = isbn13(book.isbn13 || book.isbn);
			const [record] = isbn ? await bnf.byIsbn(isbn).catch(() => []) : [];
			return record
				? { ...fromBnf(groupRecords([record])[0], record.isbn, false), brief: true }
				: null;
		},

		async bookEditions({ workIds, isbns, title, author }) {
			const lists = await Promise.all(workIds.map((id) => ol.editions(id)));
			const out: BookEdition[] = lists.flatMap((l) => l ?? []);
			let work: BnfWork | null = null;
			if (title && author) {
				const id = { keys: new Set([titleKey(title)]), isbns: new Set(isbns), number: null };
				work = pick(await bnf.byTitle(title, surnameOf(author)).catch(() => []), id);
			}
			const missing: BnfRecord[] = [];
			for (const r of work?.records ?? []) {
				const known = out.find((e) => isbn13(e.isbn) === r.isbn);
				if (!known) {
					if (!missing.some((m) => m.isbn === r.isbn)) missing.push(r);
					continue;
				}
				// Open Library's edition, with what the BnF knows better
				known.title = r.title;
				known.pages ??= r.pages;
				known.publisher ??= r.publisher;
				if (!known.languages.length && r.language) known.languages = [r.language];
			}
			// Covers by ISBN are limited to 100 requests in 5 minutes
			const covers = await Promise.all(missing.slice(0, 25).map((r) => ol.isbnCover(r.isbn)));
			out.push(
				...missing.map((r, i) => ({
					key: r.ark,
					title: r.title,
					publisher: r.publisher,
					date: r.year ? String(r.year) : null,
					year: r.year,
					languages: r.language ? [r.language] : [],
					pages: r.pages,
					cover: covers[i] ?? null,
					isbn: r.isbn,
					format: null,
					chapters: null
				}))
			);
			return out.sort(editionOrder);
		},

		async volumes(series: BookSeries, author: string) {
			const key = seriesKey(series.name);
			// The BnF has no covers, and Open Library often none under the latest ISBN: its records' own
			const [records, docs] = await Promise.all([
				bnf.byTitle(series.name, surnameOf(author)),
				ol.worksBy(author, language).catch(() => [])
			]);
			const works = groupRecords(records);
			// By title or ISBN whatever the number: publishers number a series differently
			const coverOf = (w: BnfWork) => {
				const keys = new Set([w.title, w.originalTitle].flatMap((t) => (t ? [titleKey(t)] : [])));
				const isbns = new Set(w.records.map((r) => r.isbn));
				const same = docs.filter(
					(d) =>
						hasAuthor(d.authors, w.surname) &&
						([d.title, d.edition?.title].some(
							(t) => t && keys.has(titleKey(parseTitle(t).title))
						) ||
							d.isbns.some((i) => isbns.has(i)))
				);
				const inLanguage = (code: string) =>
					same.find((d) => d.edition?.cover && d.edition.languages.includes(code))?.edition?.cover;
				return openLibraryCover(
					inLanguage(LANGUAGES[language]) ??
						inLanguage('eng') ??
						same.find((d) => d.cover)?.cover ??
						null
				);
			};
			const byNumber = new Map<number, BnfWork>();
			for (const w of works) {
				if (!w.series || !w.records.some((r) => r.series && seriesKey(r.series.name) === key))
					continue;
				const kept = byNumber.get(w.series.number);
				if (!kept || w.records.length > kept.records.length) byNumber.set(w.series.number, w);
			}
			return [...byNumber]
				.sort(([a], [b]) => a - b)
				.map(([position, w]): RelatedResult => {
					const [latest] = [...w.records].sort(newestFirst);
					return {
						provider: 'isbn13',
						externalId: latest.isbn,
						type: 'book',
						title: w.title,
						originalTitle: w.originalTitle,
						year: w.year,
						posterUrl: coverOf(w) ?? isbnImage(latest.isbn),
						isAdult: false,
						relation: 'collection',
						position,
						aliases: w.records.map((r) => `isbn13:${r.isbn}`)
					};
				});
		}
	};
}
