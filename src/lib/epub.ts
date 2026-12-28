// The chapters of an EPUB, read in the browser: the file never leaves the device, only its table
// of contents does (titles, and where each chapter starts). No library: an EPUB is a ZIP of XHTML.
import type { Chapter } from './book-progress';
import { APPARATUS, cleanChapter } from './chapter-titles';

type ZipEntry = { at: number; packed: number; size: number; method: number };

/** The files of a ZIP, from its central directory; their contents are read one at a time. */
async function openZip(file: Blob) {
	// The directory's address is in the last bytes, before a comment of at most 64 KB
	const tailAt = Math.max(0, file.size - 65_557);
	const tail = new DataView(await file.slice(tailAt).arrayBuffer());
	let end = tail.byteLength - 22;
	while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw new Error('not a zip');
	const dirSize = tail.getUint32(end + 12, true);
	const dirAt = tail.getUint32(end + 16, true);
	const dir = new DataView(await file.slice(dirAt, dirAt + dirSize).arrayBuffer());
	const files = new Map<string, ZipEntry>();
	for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
		const nameLength = dir.getUint16(p + 28, true);
		const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
		files.set(name, {
			method: dir.getUint16(p + 10, true),
			packed: dir.getUint32(p + 20, true),
			size: dir.getUint32(p + 24, true),
			at: dir.getUint32(p + 42, true)
		});
		p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
	}
	return {
		size: (name: string) => files.get(name)?.size ?? 0,
		async text(name: string) {
			const e = files.get(name);
			// A chapter is never this big; a bomb would be
			if (!e || e.size > 20_000_000) return null;
			const head = new DataView(await file.slice(e.at, e.at + 30).arrayBuffer());
			const from = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
			const data = file.slice(from, from + e.packed);
			if (e.method === 0) return data.text();
			if (e.method !== 8) return null;
			return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
		}
	};
}

const attr = (tag: string, name: string) =>
	decode(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? '');
const tags = (xml: string, name: string) =>
	xml.match(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>`, 'gi')) ?? [];

const NAMED: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' '
};
function decode(s: string) {
	return s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e: string) => {
		if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
		const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
	});
}
const plain = (html: string) =>
	decode(html.replace(/<[^>]*>/g, ''))
		.replace(/\s+/g, ' ')
		.trim();

/** A path relative to another file of the book. */
function join(base: string, href: string) {
	const out = base.split('/').slice(0, -1);
	for (const part of safeDecode(href).split('/')) {
		if (part === '..') out.pop();
		else if (part && part !== '.') out.push(part);
	}
	return out.join('/');
}
const safeDecode = (s: string) => {
	try {
		return decodeURIComponent(s);
	} catch {
		return s;
	}
};

type Item = { title: string; href: string; depth: number };

/** EPUB 3: the `<nav epub:type="toc">` list; its depth is the nesting of `<ol>`. */
function fromNav(xhtml: string): Item[] {
	const navs = xhtml.match(/<nav\b[\s\S]*?<\/nav>/gi) ?? [];
	const nav = navs.find((n) => /type\s*=\s*["'][^"']*\btoc\b/i.test(n.slice(0, 300))) ?? navs[0];
	const out: Item[] = [];
	let depth = -1;
	for (const [t, link] of (nav ?? '').matchAll(/<ol\b|<\/ol>|(<a\b[^>]*>)[\s\S]*?<\/a>/gi)) {
		if (link) out.push({ title: plain(t), href: attr(link, 'href'), depth });
		else depth += t[1] === '/' ? -1 : 1;
	}
	return out;
}
/** EPUB 2: the NCX's `navPoint`s. */
function fromNcx(xml: string): Item[] {
	const out: Item[] = [];
	let depth = -1;
	const parts = /<navPoint\b|<\/navPoint>|<text\b[^>]*>([\s\S]*?)<\/text>|<content\b[^>]*>/gi;
	for (const [t, text] of xml.slice(xml.search(/<navMap\b/i)).matchAll(parts)) {
		if (/^<navPoint/i.test(t)) out.push({ title: '', href: '', depth: ++depth });
		else if (/^<\/navPoint/i.test(t)) depth--;
		else if (text !== undefined && out.length) out.at(-1)!.title ||= plain(text);
		else if (out.length) out.at(-1)!.href ||= attr(t, 'src');
	}
	return out;
}

/** Parts hold the chapters: their children stand in their place. */
function chapterItems(items: Item[]): Item[] {
	const top = Math.min(...items.map((i) => i.depth));
	const first = items.filter((i) => i.depth === top);
	const children = items.filter((i) => i.depth === top + 1);
	const chapters = (list: Item[]) => list.filter((i) => !APPARATUS.test(i.title));
	// "Part one" is apparatus already; parts with a title of their own are few, with many children
	if (chapters(first).length < 5 && chapters(children).length > chapters(first).length) {
		const parents = new Set<Item>();
		items.forEach((i, at) => {
			if (i.depth === top && items[at + 1]?.depth === top + 1) parents.add(i);
		});
		return chapters(
			items.filter((i) => (i.depth === top && !parents.has(i)) || i.depth === top + 1)
		);
	}
	return chapters(first);
}

/** The chapters of an EPUB, null when it is not one or has no table of contents. */
export async function epubChapters(file: Blob): Promise<Chapter[] | null> {
	try {
		const zip = await openZip(file);
		const container = await zip.text('META-INF/container.xml');
		const opfPath = attr(tags(container ?? '', 'rootfile')[0] ?? '', 'full-path');
		const opf = await zip.text(opfPath);
		if (!opf) return null;
		const manifest = tags(opf, 'item').map((t) => ({
			id: attr(t, 'id'),
			path: join(opfPath, attr(t, 'href')),
			nav: /\bnav\b/.test(attr(t, 'properties')),
			ncx: attr(t, 'media-type') === 'application/x-dtbncx+xml'
		}));
		const read = async (item: (typeof manifest)[number] | undefined, parse: typeof fromNav) => {
			const text = item && (await zip.text(item.path));
			return text
				? parse(text).map((i) => {
						const [path, anchor] = i.href.split('#');
						return { ...i, path: path ? join(item.path, path) : item.path, anchor };
					})
				: [];
		};
		let items = await read(
			manifest.find((i) => i.nav),
			fromNav
		);
		if (items.length < 2)
			items = await read(
				manifest.find((i) => i.ncx),
				fromNcx
			);
		const chapters = items.length ? (chapterItems(items) as typeof items) : [];
		if (chapters.length < 2) return null;

		// Where each starts: the weight of the documents before it, then its anchor in its own
		const paths = tags(opf, 'itemref').map(
			(t) => manifest.find((i) => i.id === attr(t, 'idref'))?.path ?? ''
		);
		const starts = new Map<string, number>();
		let whole = 0;
		for (const p of paths) {
			if (!starts.has(p)) starts.set(p, whole);
			whole += zip.size(p);
		}
		const texts = new Map<string, string | null>();
		const out: Chapter[] = [];
		for (const c of chapters.slice(0, 500)) {
			let at = starts.get(c.path) ?? null;
			// The anchor only matters when several chapters share a document
			if (at !== null && c.anchor && chapters.some((o) => o !== c && o.path === c.path)) {
				if (!texts.has(c.path)) texts.set(c.path, await zip.text(c.path));
				const text = texts.get(c.path) ?? '';
				const id = safeDecode(c.anchor).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
				at += Math.max(0, text.search(new RegExp(`\\bid\\s*=\\s*["']${id}["']`)));
			}
			out.push({ title: cleanChapter(c.title), at: at === null || !whole ? null : at / whole });
		}
		return out;
	} catch {
		return null;
	}
}
