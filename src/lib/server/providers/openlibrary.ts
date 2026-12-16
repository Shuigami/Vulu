// Open Library API (books). No key; requests must carry an identifying User-Agent.
// https://openlibrary.org/developers/api — kept to 1 request/second.
import { createRateLimiter, fetchJson, type Fetch, type RateLimiter } from './http';
import {
	CREDITS_VERSION,
	mergeCrew,
	plainText,
	providerRating,
	uniqueTitles,
	type Credits,
	type Person,
	type ProviderClient,
	type SearchResult
} from './types';

const BASE = 'https://openlibrary.org';
const cover = (id: number | null | undefined, size: 'M' | 'L') =>
	id && id > 0 ? `https://covers.openlibrary.org/b/id/${id}-${size}.jpg` : null;

type SearchDoc = {
	key: string; // '/works/OL893414W'
	title: string;
	author_name?: string[];
	author_key?: string[]; // same order as author_name
	first_publish_year?: number;
	cover_i?: number;
	number_of_pages_median?: number;
	language?: string[];
	ratings_average?: number;
	ratings_count?: number;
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
// Readers' stars (1-5), from the search index (#165)
const ratings = (d: SearchDoc | undefined) =>
	d
		? providerRating('openlibrary', d.ratings_average, 5, d.ratings_count ?? 0, `${BASE}${d.key}`)
		: [];
const toResult = (d: SearchDoc): SearchResult => ({
	provider: 'openlibrary',
	externalId: workId(d.key),
	type: 'book',
	title: d.title,
	originalTitle: null,
	year: d.first_publish_year ?? null,
	posterUrl: cover(d.cover_i, 'M'),
	isAdult: false
});

export function createOpenLibraryClient(
	opts: { fetch?: Fetch; limiter?: RateLimiter } = {}
): ProviderClient {
	const fetch = opts.fetch ?? globalThis.fetch;
	const limiter = opts.limiter ?? createRateLimiter(60);
	const get = <T>(path: string, timeoutMs?: number) =>
		fetchJson<T>('openlibrary', `${BASE}${path}`, { fetch, limiter, timeoutMs });

	// `timeoutMs`: the search page gives up sooner (Open Library often takes 5-15 s); imports wait
	async function searchDocs(q: string, limit: number, timeoutMs?: number, sort?: string) {
		const params = new URLSearchParams({ q, fields: SEARCH_FIELDS, limit: String(limit) });
		if (sort) params.set('sort', sort);
		return (await get<{ docs: SearchDoc[] }>(`/search.json?${params}`, timeoutMs))?.docs ?? [];
	}

	return {
		types: ['book'],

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
				const [doc] = await searchDocs(q, 1);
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
						titles: uniqueTitles([{ title: doc.title, locale: null }])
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

		async search(q) {
			return (await searchDocs(q, 20, 4000)).map(toResult);
		},

		async trending() {
			const res = await get<{ works: SearchDoc[] }>('/trending/weekly.json?limit=20');
			return (res?.works ?? []).map(toResult);
		},

		async get(id) {
			let work = await get<Work>(`/works/${encodeURIComponent(id)}.json`);
			// Merged works are redirects to the surviving one
			if (work?.type.key === '/type/redirect' && work.location) {
				work = await get<Work>(`${work.location}.json`);
			}
			if (!work?.title) return null;
			const realId = workId(work.key);
			// Authors and page count are only exposed by the search index
			const [doc] = await searchDocs(`key:/works/${realId}`, 1);

			return {
				media: {
					type: 'book',
					title: work.title,
					originalTitle: null,
					overview: plainText(
						typeof work.description === 'string' ? work.description : work.description?.value
					),
					status: 'finished',
					startDate: doc?.first_publish_year ? `${doc.first_publish_year}-01-01` : null,
					// Deleted covers are listed as -1
					posterUrl: cover(work.covers?.find((c) => c > 0) ?? doc?.cover_i, 'L'),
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
	};
}
