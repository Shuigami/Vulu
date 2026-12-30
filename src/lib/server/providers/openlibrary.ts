// Open Library API (books). No key; requests must carry an identifying User-Agent.
// https://openlibrary.org/developers/api — kept to 1 request/second.
import { withoutMarkdown } from '../../markdown';
import { isbn13 } from '../../book-titles';
import { createRateLimiter, fetchJson, type Fetch, type RateLimiter } from './http';
import {
	type MediaType,
	CREDITS_VERSION,
	mergeCrew,
	plainText,
	providerRating,
	uniqueTitles,
	type BookEdition,
	type Credits,
	type Person,
	type ProviderClient,
	type SearchResult
} from './types';

const BASE = 'https://openlibrary.org';
const cover = (id: number | null | undefined, size: 'M' | 'L') =>
	id && id > 0 ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg` : null;
/**
 * A cover that 404s when Open Library has no image for it (#185), instead of a 1×1 GIF: the
 * page then shows its fallback tile.
 */
const strictCover = (id: number) => `${cover(id, 'L')}?default=false`;

type SearchDoc = {
	key: string; // '/works/OL893414W'
	title: string;
	author_name?: string[];
	author_key?: string[]; // same order as author_name
	first_publish_year?: number;
	cover_i?: number;
	number_of_pages_median?: number;
	language?: string[];
	edition_count?: number;
	isbn?: string[];
	ratings_average?: number;
	ratings_count?: number;
	// The edition matching the query (an ISBN, a title in a language), with `EDITION_FIELDS` (#168)
	editions?: {
		docs: {
			key: string;
			title?: string;
			subtitle?: string;
			publisher?: string[];
			publish_date?: string[];
			cover_i?: number;
			isbn?: string[];
			language?: string[];
		}[];
	};
};
type Edition = {
	key: string; // '/books/OL26803794M'
	title?: string;
	subtitle?: string;
	publishers?: string[];
	publish_date?: string;
	number_of_pages?: number;
	languages?: { key: string }[]; // '/languages/eng'
	covers?: number[];
	isbn_13?: string[];
	isbn_10?: string[];
	physical_format?: string;
	table_of_contents?: { level?: number; title?: string; label?: string; pagenum?: string }[];
};
type Work = {
	key: string;
	type: { key: string };
	location?: string; // set on '/type/redirect'
	title?: string;
	description?: string | { value: string };
	covers?: number[];
	subjects?: string[];
};

const SEARCH_FIELDS =
	'key,title,author_name,author_key,first_publish_year,cover_i,number_of_pages_median,ratings_average,ratings_count';
// `default=false`: a 404 instead of a blank image when the author has no photo (the page shows initials)
const authorPhoto = (key: string | undefined, size: 'M' | 'L' = 'M') =>
	key ? `https://covers.openlibrary.org/a/olid/${key}-${size}.jpg?default=false` : null;
const credits = (d: SearchDoc | undefined): Credits => ({
	v: CREDITS_VERSION,
	crew: mergeCrew(
		(d?.author_name ?? []).map((name, i) => ({
			...(d?.author_key?.[i] && { id: d.author_key[i] }),
			name,
			image: authorPhoto(d?.author_key?.[i]),
			role: 'author'
		}))
	),
	cast: []
});
const workId = (key: string) => key.replace('/works/', '');
const editionId = (key: string) => key.replace('/books/', '');
const yearIn = (date: string | null | undefined) => {
	const y = date?.match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[0];
	return y ? Number(y) : null;
};
/** The top-level entries of a table of contents, empty when it has none. */
function tocRows(toc: Edition['table_of_contents']) {
	const rows = (toc ?? []).filter((r) => (r.title ?? r.label ?? '').trim());
	const top = Math.min(...rows.map((r) => r.level ?? 0));
	return rows.filter((r) => (r.level ?? 0) === top);
}
/** Chapters from a table of contents (#167), null when it has none. */
function tocChapters(toc: Edition['table_of_contents']) {
	const n = tocRows(toc).length;
	return n >= 2 ? n : null;
}
function toEdition(e: Edition): BookEdition {
	return {
		key: editionId(e.key),
		title: [e.title, e.subtitle].filter(Boolean).join(': ') || '?',
		publisher: e.publishers?.[0] ?? null,
		date: e.publish_date ?? null,
		year: yearIn(e.publish_date),
		languages: (e.languages ?? []).map((l) => l.key.replace('/languages/', '')),
		pages: e.number_of_pages && e.number_of_pages > 0 ? e.number_of_pages : null,
		cover: cover(
			e.covers?.find((c) => c > 0),
			'L'
		),
		isbn: e.isbn_13?.[0] ?? e.isbn_10?.[0] ?? null,
		format: e.physical_format ?? null,
		chapters: tocChapters(e.table_of_contents)
	};
}
/** Editions with a cover and a page count first, then the newest. */
export const editionOrder = (a: BookEdition, b: BookEdition) =>
	Number(!!b.cover) + Number(!!b.pages) - (Number(!!a.cover) + Number(!!a.pages)) ||
	(b.year ?? 0) - (a.year ?? 0);
/** The edition an ISBN search matched, from the search index (no request of its own). */
function searchEdition(d: SearchDoc): BookEdition | null {
	const e = d.editions?.docs[0];
	if (!e) return null;
	const date = e.publish_date?.[0] ?? null;
	return {
		key: editionId(e.key),
		title: e.title ?? d.title,
		publisher: e.publisher?.[0] ?? null,
		date,
		year: yearIn(date),
		languages: e.language ?? [],
		pages: null,
		cover: cover(e.cover_i, 'L'),
		isbn: e.isbn?.find((i) => i.length === 13) ?? e.isbn?.[0] ?? null,
		format: null,
		chapters: null
	};
}
const EDITION_FIELDS =
	'editions,editions.key,editions.title,editions.subtitle,editions.publisher,editions.publish_date,editions.cover_i,editions.isbn,editions.language';
// Readers' stars (1-5), from the search index (#165)
const ratings = (d: SearchDoc | undefined) =>
	d
		? providerRating('openlibrary', d.ratings_average, 5, d.ratings_count ?? 0, `${BASE}${d.key}`)
		: [];
/** A work of the search index, with what tells it from another record of the same book (books.ts). */
export type OpenLibraryDoc = {
	workId: string;
	title: string;
	authors: string[];
	authorKeys: string[];
	editionCount: number;
	year: number | null;
	cover: number | null;
	isbns: string[];
	/** Readers who rated it. */
	votes?: number;
	/** The edition the index picked for the query and the language asked. */
	edition: {
		title: string;
		subtitle: string | null;
		languages: string[];
		cover: number | null;
		isbn: string | null;
	} | null;
};
const isbnsOf = (list: string[] | undefined) => [
	...new Set((list ?? []).flatMap((i) => isbn13(i) ?? []))
];
function toDoc(d: SearchDoc): OpenLibraryDoc {
	const e = d.editions?.docs[0];
	return {
		workId: workId(d.key),
		title: d.title,
		authors: d.author_name ?? [],
		authorKeys: d.author_key ?? [],
		editionCount: d.edition_count ?? 0,
		year: d.first_publish_year ?? null,
		cover: d.cover_i ?? null,
		votes: d.ratings_count,
		isbns: isbnsOf([...(d.isbn ?? []), ...(e?.isbn ?? [])]),
		edition: e?.title
			? {
					title: e.title,
					subtitle: e.subtitle ?? null,
					languages: e.language ?? [],
					cover: e.cover_i ?? null,
					isbn: isbnsOf(e.isbn)[0] ?? null
				}
			: null
	};
}
const DOC_FIELDS =
	'key,title,author_name,author_key,edition_count,first_publish_year,cover_i,ratings_count';
/** Open Library's stand-ins for translations: "No, original English-language work". */
const isPlaceholder = (d: SearchDoc) => /original English-language work/i.test(d.title);
/** A search result's cover. */
export const openLibraryCover = (id: number | null) => cover(id, 'M');

/** What a work's editions say of it: their titles by language, ISBNs and tables of contents. */
export type EditionDetails = {
	titles: { title: string; subtitle: string | null; language: string | null }[];
	isbns: { isbn: string; language: string | null }[];
	tocs: {
		language: string | null;
		rows: { title: string; page: number | null }[];
		pages: number | null;
	}[];
};

const toResult = (d: SearchDoc): SearchResult => ({
	provider: 'openlibrary',
	externalId: workId(d.key),
	type: 'book',
	title: d.title,
	originalTitle: null,
	year: d.first_publish_year ?? null,
	votes: d.ratings_count,
	posterUrl: cover(d.cover_i, 'M'),
	isAdult: false
});

export function createOpenLibraryClient(opts: { fetch?: Fetch; limiter?: RateLimiter } = {}) {
	const fetch = opts.fetch ?? globalThis.fetch;
	// Requests that name their application may go up to 3 a second: the 3 a book's page needs
	// leave together, 2 a second on average
	const limiter = opts.limiter ?? createRateLimiter(120, 3);
	// `waiting`: someone is; Open Library lets some new connections hang for 5 s, then drops them
	const get = <T>(path: string, timeoutMs?: number, waiting = false) =>
		fetchJson<T>('openlibrary', `${BASE}${path}`, {
			fetch,
			limiter,
			timeoutMs,
			...(waiting && { hedgeMs: 1500 })
		});

	// `timeoutMs`: the search page gives up sooner (Open Library often takes 5-15 s); imports wait
	async function searchDocs(
		q: string,
		limit: number,
		timeoutMs?: number,
		sort?: string,
		fields = SEARCH_FIELDS,
		language?: string,
		waiting = false
	) {
		const params = new URLSearchParams({ q, fields, limit: String(limit) });
		if (language) params.set('lang', language);
		if (sort) params.set('sort', sort);
		return (
			(await get<{ docs: SearchDoc[] }>(`/search.json?${params}`, timeoutMs, waiting))?.docs ?? []
		);
	}

	/**
	 * The first of `ids` whose image exists (a HEAD request each, at most 3), as a strict URL;
	 * when the check cannot be made, the first one.
	 */
	async function firstCover(ids: number[]) {
		for (const id of ids.slice(0, 3)) {
			try {
				const res = await fetch(strictCover(id), { method: 'HEAD', redirect: 'manual' });
				// 302 to the image on archive.org, or the image itself
				if (res.status < 400 && res.status !== 0) return strictCover(id);
			} catch {
				return strictCover(ids[0]);
			}
		}
		return null;
	}

	const allEditions = async (id: string, waiting = false) =>
		(
			await get<{ entries: Edition[] }>(
				`/works/${encodeURIComponent(id)}/editions.json?limit=500`,
				undefined,
				waiting
			)
		)?.entries.filter((e) => e.key?.startsWith('/books/')) ?? null;

	return {
		types: ['book'] as const,

		/** Works matching `q`, with the edition of each that answers it best in `language` ("fr"). */
		async searchWorks(q: string, language: string, timeoutMs?: number) {
			const fields = `${DOC_FIELDS},${EDITION_FIELDS}`;
			return (await searchDocs(q, 20, timeoutMs, undefined, fields, language, true)).map(toDoc);
		},

		/** The books most marked as read, among those with an edition in `language` ("fre"). */
		async mostRead(language: string, lang: string) {
			const fields = `${DOC_FIELDS},${EDITION_FIELDS}`;
			const q = `language:${language}`;
			return (
				(await searchDocs(q, 40, 20_000, 'already_read', fields, lang))
					.filter((d) => !isPlaceholder(d))
					.map(toDoc)
					// A learner's bilingual edition does not name the book
					.map((d) => (d.edition && d.edition.languages.length > 1 ? { ...d, edition: null } : d))
			);
		},

		/** An author's works, those with the most editions first: duplicates are looked for in them. */
		async authorWorks(authorKey: string) {
			const fields = `${DOC_FIELDS},isbn,${EDITION_FIELDS}`;
			return (await searchDocs(`author_key:${authorKey}`, 200, 20_000, 'editions', fields)).map(
				toDoc
			);
		},

		/** The works under an author's name, with the edition of each in `language` ("fr"). */
		async worksBy(author: string, language: string) {
			const words = author.replace(/[^\p{L}\p{N}\s]+/gu, ' ').trim();
			if (!words) return [];
			const fields = `${DOC_FIELDS},isbn,${EDITION_FIELDS}`;
			return (
				await searchDocs(`author:(${words})`, 200, undefined, 'editions', fields, language, true)
			).map(toDoc);
		},

		/** What the editions of a work say of it. */
		async editionDetails(id: string, waiting = false): Promise<EditionDetails> {
			const entries = (await allEditions(id, waiting)) ?? [];
			const lang = (e: Edition) => e.languages?.[0]?.key.replace('/languages/', '') ?? null;
			return {
				titles: entries.flatMap((e) =>
					e.title ? [{ title: e.title, subtitle: e.subtitle ?? null, language: lang(e) }] : []
				),
				isbns: entries.flatMap((e) =>
					isbnsOf([...(e.isbn_13 ?? []), ...(e.isbn_10 ?? [])]).map((isbn) => ({
						isbn,
						language: lang(e)
					}))
				),
				tocs: entries.flatMap((e) => {
					const rows = tocRows(e.table_of_contents).map((r) => ({
						title: (r.title || r.label || '').trim(),
						page: Number(/^\d+$/.exec(r.pagenum?.trim() ?? '')?.[0]) || null
					}));
					return rows.length ? [{ language: lang(e), rows, pages: e.number_of_pages || null }] : [];
				})
			};
		},

		/** Whether a cover exists for this ISBN; its URL if so. */
		async isbnCover(isbn: string) {
			const url = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
			try {
				const res = await fetch(url, {
					method: 'HEAD',
					redirect: 'manual',
					signal: AbortSignal.timeout(5000)
				});
				return res.status < 400 && res.status !== 0 ? url : null;
			} catch {
				return null;
			}
		},

		// One search request per attempt: the search index carries everything a book needs.
		async lookup({ isbn13, isbn, title, author }) {
			const words = (s: string) => s.replace(/[^\p{L}\p{N}\s']/gu, ' ').trim();
			const attempts = [
				isbn13 && `isbn:${isbn13}`,
				isbn && `isbn:${isbn}`,
				words(title) &&
					`title:(${words(title)})${author && words(author) ? ` author:(${words(author)})` : ''}`
			].filter((q): q is string => !!q);
			for (const q of attempts) {
				const byIsbn = q.startsWith('isbn:');
				// By ISBN, the matched edition comes along (#168)
				const fields = byIsbn ? `${SEARCH_FIELDS},${EDITION_FIELDS}` : SEARCH_FIELDS;
				const [doc] = await searchDocs(q, 1, undefined, undefined, fields);
				if (doc) {
					return {
						media: {
							type: 'book',
							title: doc.title,
							status: 'finished',
							startDate: doc.first_publish_year ? `${doc.first_publish_year}-01-01` : null,
							posterUrl: cover(doc.cover_i, 'L'),
							totalUnits: doc.number_of_pages_median ?? null,
							extra: {
								authors: doc.author_name ?? [],
								credits: credits(doc),
								ratings: ratings(doc)
							}
						},
						externalIds: [{ provider: 'openlibrary', externalId: workId(doc.key) }],
						titles: uniqueTitles([{ title: doc.title, locale: null }]),
						edition: byIsbn ? searchEdition(doc) : null
					};
				}
			}
			return null;
		},

		// Someone's page (#159): the author and their works from the search index (years, covers)
		async person(id) {
			const [author, docs] = await Promise.all([
				get<{
					name?: string;
					bio?: string | { value: string };
					birth_date?: string;
				}>(`/authors/${encodeURIComponent(id)}.json`),
				searchDocs(`author_key:${id}`, 100, undefined, 'new')
			]);
			if (!author?.name) return null;
			const bio = typeof author.bio === 'string' ? author.bio : author.bio?.value;
			return {
				name: author.name,
				image: authorPhoto(id, 'L'),
				bio: plainText(bio) || null,
				// Free text ("12 May 1920", "1920"): only a year is kept for sure
				birthday: author.birth_date?.match(/\b\d{4}\b/)?.[0] ?? null,
				works: docs.map((d) => ({ ...toResult(d), role: 'author' as const, character: null }))
			} satisfies Person;
		},

		// The editions of a work (#168), at most 500 (popular works have hundreds)
		async editions(id) {
			return (await allEditions(id))?.map(toEdition).sort(editionOrder) ?? null;
		},

		async search(q) {
			return (await searchDocs(q, 20, 4000)).map(toResult);
		},

		async trending() {
			const res = await get<{ works: SearchDoc[] }>('/trending/weekly.json?limit=20');
			return (res?.works ?? []).filter((d) => !isPlaceholder(d)).map(toResult);
		},

		// `quick`: the cover is not checked (a missing one shows the title's tile until it is)
		async get(id: string, _type?: MediaType, { quick = false }: { quick?: boolean } = {}) {
			// Authors and page count are only exposed by the search index
			const about = async (key: string) =>
				(
					await searchDocs(
						`key:/works/${key}`,
						1,
						undefined,
						undefined,
						undefined,
						undefined,
						quick
					)
				)[0];
			const [found, asked] = await Promise.all([
				get<Work>(`/works/${encodeURIComponent(id)}.json`, undefined, quick),
				about(id)
			]);
			let work = found;
			// Merged works are redirects to the surviving one
			if (work?.type.key === '/type/redirect' && work.location) {
				work = await get<Work>(`${work.location}.json`);
			}
			if (!work?.title) return null;
			const realId = workId(work.key);
			const doc = realId === id ? asked : await about(realId);
			// Deleted covers are listed as -1; some ids have no image (#185): the first that has one
			const covers = [...new Set([...(work.covers ?? []), doc?.cover_i ?? 0])].filter((c) => c > 0);
			const posterUrl = quick
				? covers.length
					? strictCover(covers[0])
					: null
				: await firstCover(covers);

			return {
				media: {
					type: 'book',
					title: work.title,
					originalTitle: null,
					overview: plainText(
						withoutMarkdown(
							(typeof work.description === 'string' ? work.description : work.description?.value) ??
								''
						)
					),
					status: 'finished',
					startDate: doc?.first_publish_year ? `${doc.first_publish_year}-01-01` : null,
					posterUrl,
					totalUnits: doc?.number_of_pages_median ?? null,
					extra: {
						authors: doc?.author_name ?? [],
						credits: credits(doc),
						ratings: ratings(doc),
						subjects: (work.subjects ?? []).slice(0, 20)
					}
				},
				externalIds: [{ provider: 'openlibrary', externalId: realId }],
				titles: uniqueTitles([{ title: work.title, locale: null }])
			};
		}
	} satisfies ProviderClient & Record<string, unknown>;
}
export type OpenLibraryClient = ReturnType<typeof createOpenLibraryClient>;
