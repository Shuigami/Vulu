import { describe, expect, it } from 'vitest';
import { createBnfClient, groupRecords, parseRecords } from './bnf';
import { createBooksClient } from './books';
import { createOpenLibraryClient } from './openlibrary';
import { bestToc } from './toc';

const field = (tag: string, subs: [string, string][]) =>
	`<mxc:datafield tag="${tag}" ind1=" " ind2=" ">${subs
		.map(([c, v]) => `<mxc:subfield code="${c}">${v}</mxc:subfield>`)
		.join('')}</mxc:datafield>`;
type Rec = {
	ark: string;
	isbn: string;
	title: string;
	original?: string;
	volume?: string;
	pages?: string;
};
const record = ({ ark, isbn, title, original, volume, pages = '1 vol. (469 p.)' }: Rec) =>
	`<mxc:record format="UNIMARC" id="ark:/12148/${ark}" type="Bibliographic">${[
		field('010', [['a', isbn]]),
		field('101', [['a', 'fre']]),
		field('200', [['a', title]]),
		field('210', [
			['c', 'Milady'],
			['d', 'impr. 2011']
		]),
		field('215', [['a', pages]]),
		original ? field('454', [['t', original]]) : '',
		volume
			? field('461', [
					['t', 'Sorceleur'],
					['v', volume]
				])
			: '',
		field('700', [
			['a', 'Sapkowski'],
			['b', 'Andrzej']
		])
	].join('')}</mxc:record>`;
const sword = {
	ark: 'cb42440795q',
	isbn: '978-2-8112-0507-2',
	title: '\u0098L&apos;\u009cépée de la providence',
	original: 'Miecz przeznaczenia',
	volume: '2'
};

describe('BnF records', () => {
	it('reads an edition: title, original title, series, pages', () => {
		expect(parseRecords(record(sword))).toEqual([
			{
				ark: 'cb42440795q',
				isbn: '9782811205072',
				title: "L'épée de la providence",
				originalTitle: 'Miecz przeznaczenia',
				surname: 'Sapkowski',
				author: 'Andrzej Sapkowski',
				series: { name: 'Sorceleur', number: 2 },
				language: 'fre',
				publisher: 'Milady',
				year: 2011,
				pages: 469,
				summary: null
			}
		]);
	});

	it('leaves out sets and volumes bound together, and gathers the editions of a book', () => {
		const records = parseRecords(
			[
				record(sword),
				record({ ...sword, ark: 'cb2', isbn: '9782253263654', original: undefined }),
				record({ ...sword, ark: 'cb3', isbn: '9782298151916', volume: '1-2' }),
				record({ ...sword, ark: 'cb4', isbn: '9782352941408', pages: '2 vol.' }),
				record({ ark: 'cb5', isbn: '9782811205065', title: 'Le dernier voeu', volume: '1' })
			].join('')
		);
		const works = groupRecords(records);
		expect(works.map((w) => [w.title, w.series?.number, w.records.length])).toEqual([
			["L'épée de la providence", 2, 2],
			['Le dernier voeu', 1, 1]
		]);
	});
});

/** Open Library with the French volume 2 filed apart from the book it is, and the BnF. */
function fakes({ bnfDown = false, calls = [] as string[] } = {}) {
	const doc = (id: string, title: string, count: number, extra = {}) => ({
		key: `/works/${id}`,
		title,
		author_name: ['Andrzej Sapkowski'],
		author_key: ['OL368638A'],
		edition_count: count,
		first_publish_year: 1992,
		number_of_pages_median: 400,
		...extra
	});
	const orphan = doc('OL2W', 'Sorceleur, T2', 1, {
		editions: {
			docs: [
				{
					key: '/books/OL2M',
					title: 'Sorceleur, T2',
					subtitle: "L'Épée de la providence",
					isbn: ['9782811205072']
				}
			]
		}
	});
	// More ISBNs than a result keeps
	const isbn = Array.from({ length: 40 }, (_, i) => `97800000${String(i).padStart(4, '0')}`);
	const main = doc('OL1W', 'Miecz przeznaczenia', 28, {
		cover_i: 77,
		isbn: isbn.map(
			(i) => i + ((10 - ([...i].reduce((n, d, k) => n + +d * (k % 2 ? 3 : 1), 0) % 10)) % 10)
		)
	});
	const other = doc('OL3W', 'Krew elfów', 29);
	const box = doc('OL4W', 'Witcher 7 Books Collection Set', 1, { isbn: ['9782811205072'] });
	const json = (body: unknown) => new Response(JSON.stringify(body));
	const fetch = (async (input: string | URL | Request) => {
		const url = decodeURIComponent(String(input)).replace(/\+/g, ' ');
		calls.push(url);
		if (url.includes('catalogue.bnf.fr'))
			return bnfDown ? new Response('', { status: 400 }) : new Response(record(sword));
		if (url.includes('covers.')) return new Response(null, { status: 404 });
		if (url.includes('OL2W/editions'))
			return json({
				entries: [
					{
						key: '/books/OL2M',
						title: 'Sorceleur, T2',
						subtitle: "L'Épée de la providence",
						isbn_13: ['9782811205072']
					}
				]
			});
		if (url.includes('OL1W/editions'))
			return json({
				entries: [
					{ key: '/books/OL1M', title: 'Sword of Destiny', languages: [{ key: '/languages/eng' }] }
				]
			});
		if (url.includes('/works/OL2W.json'))
			return json({ key: '/works/OL2W', type: { key: '/type/work' }, title: 'Sorceleur, T2' });
		if (url.includes('/works/OL1W.json'))
			return json({
				key: '/works/OL1W',
				type: { key: '/type/work' },
				title: 'Miecz przeznaczenia'
			});
		if (url.includes('q=key:/works/OL2W')) return json({ docs: [orphan] });
		if (url.includes('q=key:/works/OL1W')) return json({ docs: [main] });
		if (url.includes('q=author:')) return json({ docs: [main] });
		if (url.includes('q=author_key:')) return json({ docs: [other, main, orphan, box] });
		return json({ docs: [orphan] });
	}) as typeof globalThis.fetch;
	const opts = { fetch, limiter: async () => {} };
	return createBooksClient(createOpenLibraryClient(opts), createBnfClient(opts), 'fr');
}

describe('books client', () => {
	it('finds a translation by its French title, once', async () => {
		const results = await fakes().search("l'epee de la providence", 'book');
		expect(results).toMatchObject([
			{
				provider: 'openlibrary',
				externalId: 'OL2W',
				title: "L'épée de la providence",
				originalTitle: 'Miecz przeznaczenia',
				series: { name: 'Sorceleur', number: 2 }
			}
		]);
	});

	it('answers with Open Library alone first, asked once for both answers', async () => {
		const calls: string[] = [];
		const client = fakes({ calls });
		const quick = await client.search("l'epee de la providence", 'book', { quick: true });
		expect(quick).toMatchObject([{ externalId: 'OL2W' }]);
		expect(calls.some((u) => u.includes('bnf.fr'))).toBe(false);
		const [full] = await client.search("l'epee de la providence", 'book');
		expect(full.originalTitle).toBe('Miecz przeznaczenia');
		expect(calls.filter((u) => u.includes('/search.json'))).toHaveLength(1);
	});

	it('opens a book with three requests, its cover unchecked', async () => {
		const calls: string[] = [];
		const book = await fakes({ calls }).get('OL1W', 'book', { quick: true });
		expect(book).toMatchObject({ brief: true, media: { title: 'Miecz przeznaczenia' } });
		expect(calls).toHaveLength(3);
	});

	it('gathers a volume filed apart into the book it translates', async () => {
		const book = await fakes().get('OL2W', 'book');
		expect(book?.externalIds).toEqual([
			{ provider: 'openlibrary', externalId: 'OL1W' },
			{ provider: 'openlibrary', externalId: 'OL2W' },
			{ provider: 'isbn13', externalId: '9782811205072' }
		]);
		expect(book?.media).toMatchObject({
			title: 'Miecz przeznaczenia',
			extra: {
				books: 2,
				i18n: { fr: { title: "L'épée de la providence" }, en: { title: 'Sword of Destiny' } },
				series: { name: 'Sorceleur', number: 2 }
			}
		});
		expect(book?.titles.map((t) => t.title)).toContain("L'épée de la providence");
	});

	it('works without the BnF, and says the answer is not complete', async () => {
		const client = fakes({ bnfDown: true });
		const results = await client.search('sorceleur', 'book');
		expect(results).toMatchObject({ partial: true, 0: { title: "L'Épée de la providence" } });
		expect((await client.get('OL2W', 'book'))?.media.extra).not.toHaveProperty('books');
	});

	it('shows the volumes of a series with the covers of Open Library', async () => {
		const volumes = await fakes().volumes!({ name: 'Sorceleur', number: 1 }, 'Andrzej Sapkowski');
		expect(volumes.find((v) => v.position === 2)).toMatchObject({
			title: "L'épée de la providence",
			posterUrl: 'https://covers.openlibrary.org/b/id/77-M.jpg'
		});
	});

	it('lists the editions of every record, completed by the BnF', async () => {
		const editions = await fakes().bookEditions!({
			workIds: ['OL1W', 'OL2W'],
			isbns: ['9782811205072'],
			title: "L'épée de la providence",
			author: 'Andrzej Sapkowski'
		});
		expect(editions.find((e) => e.key === 'OL2M')).toMatchObject({
			title: "L'épée de la providence",
			pages: 469,
			publisher: 'Milady',
			languages: ['fre']
		});
		expect(editions).toHaveLength(2);
	});
});

describe('bestToc', () => {
	const rows = (titles: string[], page?: number) =>
		titles.map((title, i) => ({ title, page: page ? 1 + i * page : null }));
	const english = ['1. One', '2. Two', '3. Three', '4. Four', '5. Five --'];

	it('keeps the count editions agree on, without numbering nor apparatus, by language', () => {
		const toc = bestToc([
			{ language: 'eng', pages: 100, rows: rows(['Title page', ...english, 'Index']) },
			{ language: 'fre', pages: 200, rows: rows(['Un', 'Deux', 'Trois', 'Quatre', 'Cinq'], 40) },
			{ language: 'eng', pages: null, rows: rows([...english, 'Six', 'Seven']) }
		]);
		expect(toc?.fr.map((c) => c.at)).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
		// The same chapters in another edition: they start at the same places
		expect(toc?.en[4]).toEqual({ title: 'Five', at: 0.8 });
	});

	it('keeps the count of an edition in another language, not its titles', () => {
		const foreign = {
			language: 'pol',
			pages: 100,
			rows: rows(['Jeden', 'Dwa', 'Trzy', 'Cztery', 'Pięć'], 20)
		};
		const toc = bestToc([foreign]);
		expect(toc?.any.map((c) => c.title)).toEqual(['', '', '', '', '']);
		expect(toc?.any[1].at).toBe(0.2);
		// Titles in a language nobody gave are kept, placed by the other edition
		const both = bestToc([foreign, { language: null, pages: null, rows: rows(english) }]);
		expect(both?.any[1]).toEqual({ title: 'Two', at: 0.2 });
	});

	it('is null for the parts of a book', () => {
		expect(
			bestToc([{ language: 'eng', pages: 500, rows: rows(['Book I', 'Dune', 'Book II']) }])
		).toBeNull();
	});
});

it('keeps apart the French volumes a book was cut into', async () => {
	const volumes = [
		{ ark: 'cb1', isbn: '9782290308325', title: "L'assassin du roi", volume: '2' },
		{ ark: 'cb2', isbn: '9782290313077', title: 'La nef du crépuscule', volume: '3' }
	].map((v) => record({ ...v, original: 'Royal assassin' }));
	const doc = (id: string, title: string, n: number, isbn: string[]) => ({
		key: `/works/${id}`,
		title,
		author_name: ['Andrzej Sapkowski'],
		author_key: ['OL9A'],
		edition_count: n,
		isbn
	});
	const novel = doc('OL1W', 'Royal Assassin', 40, []);
	const third = doc('OL3W', 'La nef du crépuscule', 1, ['9782290313077']);
	const json = (body: unknown) => new Response(JSON.stringify(body));
	const fetch = (async (input: string | URL | Request) => {
		const url = decodeURIComponent(String(input)).replace(/\+/g, ' ');
		if (url.includes('bnf.fr'))
			return new Response(url.includes('nef du') ? volumes[1] : volumes.join(''));
		if (url.includes('/editions'))
			return json({
				entries: url.includes('OL3W')
					? [{ key: '/books/OL3M', title: 'La nef du crépuscule', isbn_13: ['9782290313077'] }]
					: []
			});
		if (url.includes('.json?') || url.includes('q='))
			return json({
				docs: url.includes('q=author_key:')
					? [novel, third]
					: [url.includes('OL3W') ? third : novel]
			});
		return json({
			key: `/works/${url.includes('OL3W') ? 'OL3W' : 'OL1W'}`,
			type: { key: '/type/work' },
			title: url.includes('OL3W') ? third.title : novel.title
		});
	}) as typeof globalThis.fetch;
	const opts = { fetch, limiter: async () => {} };
	const client = createBooksClient(createOpenLibraryClient(opts), createBnfClient(opts), 'fr');
	const ids = async (id: string) =>
		(await client.get(id, 'book'))?.externalIds
			.filter((i) => i.provider === 'openlibrary')
			.map((i) => i.externalId);
	expect(await ids('OL3W')).toEqual(['OL3W']);
	const whole = await client.get('OL1W', 'book');
	expect(whole?.media.extra?.series).toBeNull();
	expect(whole?.externalIds).toEqual([{ provider: 'openlibrary', externalId: 'OL1W' }]);
});

describe('classics (quick start)', () => {
	it('the most read books, by their title in the language, without empty records', async () => {
		const urls: string[] = [];
		const doc = (n: number, title: string, french: string) => ({
			key: `/works/OL${n}W`,
			title,
			author_name: [`Author ${n}`],
			edition_count: 5,
			cover_i: n,
			editions: { docs: [{ title: french, language: ['fre'], cover_i: n * 10 }] }
		});
		const fetch = async (input: unknown) => {
			urls.push(String(input));
			const docs = [
				doc(1, "Harry Potter and the Philosopher's Stone", "Harry Potter à l'école des sorciers"),
				doc(2, 'No, original English-language work', 'No, original English-language work'),
				doc(3, 'Animal Farm', 'La ferme des animaux'),
				doc(4, 'The Trial', 'The Trial - bilingual edition')
			];
			docs[3].editions.docs[0].language.push('eng');
			return new Response(JSON.stringify({ docs }));
		};
		const limiter = async () => {};
		const books = createBooksClient(
			createOpenLibraryClient({ fetch, limiter }),
			createBnfClient({ fetch, limiter })
		);
		expect((await books.classics!('book')).map((b) => b.title)).toEqual([
			"Harry Potter à l'école des sorciers",
			'La ferme des animaux',
			'The Trial'
		]);
		expect(urls).toHaveLength(1);
		expect(urls[0]).toContain('sort=already_read');
	});
});
