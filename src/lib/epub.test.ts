import { deflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { epubChapters } from './epub';

function zipOf(files: Record<string, string>) {
	const [parts, dir]: [Buffer[], Buffer[]] = [[], []];
	let at = 0;
	for (const [name, text] of Object.entries(files)) {
		const [n, raw] = [Buffer.from(name), Buffer.from(text)];
		const data = deflateRawSync(raw);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(8, 8);
		local.writeUInt16LE(n.length, 26);
		const c = Buffer.alloc(46);
		c.writeUInt32LE(0x02014b50, 0);
		c.writeUInt16LE(8, 10);
		c.writeUInt32LE(data.length, 20);
		c.writeUInt32LE(raw.length, 24);
		c.writeUInt16LE(n.length, 28);
		c.writeUInt32LE(at, 42);
		parts.push(local, n, data);
		dir.push(c, n);
		at += 30 + n.length + data.length;
	}
	const d = Buffer.concat(dir);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt32LE(d.length, 12);
	end.writeUInt32LE(at, 16);
	return new Blob([new Uint8Array(Buffer.concat([...parts, d, end]))]);
}
const container = `<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>`;
const opf = (docs: string[], toc: string) =>
	`<package><manifest>${toc}${docs.map((d) => `<item id="${d}" href="text/${d}.xhtml"/>`).join('')}</manifest>
	<spine>${docs.map((d) => `<itemref idref="${d}"/>`).join('')}</spine></package>`;

it('reads the chapters of an EPUB 3, inside its parts, with their places', async () => {
	const file = zipOf({
		'META-INF/container.xml': container,
		'OEBPS/book.opf': opf(
			['c1', 'c2'],
			'<item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>'
		),
		'OEBPS/nav.xhtml': `<nav epub:type="landmarks"><ol><li><a href="x">Nope</a></li></ol></nav>
			<nav epub:type="toc"><ol>
			<li><a href="text/c1.xhtml">Couverture</a></li>
			<li><a href="text/c1.xhtml">Le Nord</a><ol>
				<li><a href="text/c1.xhtml">1. La voix &amp; la raison</a></li>
				<li><a href="text/c1.xhtml#two">2. Le <i>sorceleur</i></a></li></ol></li>
			<li><a href="text/c2.xhtml">Le Sud</a><ol>
				<li><a href="text/c2.xhtml">3. Un grain de v&#xe9;rit&#233;</a></li></ol></li>
			</ol></nav>`,
		'OEBPS/text/c1.xhtml': `${'a'.repeat(50)}<h2 id="two">${'b'.repeat(200)}`.slice(0, 100),
		'OEBPS/text/c2.xhtml': 'c'.repeat(100)
	});
	const chapters = await epubChapters(file);
	expect(chapters?.map((c) => c.title)).toEqual([
		'La voix & la raison',
		'Le sorceleur',
		'Un grain de vérité'
	]);
	expect(chapters?.map((c) => c.at)).toEqual([0, expect.closeTo(0.27, 1), 0.5]);
});

it('reads the NCX of an EPUB 2, chapters with a number only keeping an empty title', async () => {
	const point = (n: number, title: string) =>
		`<navPoint id="p${n}"><navLabel><text>${title}</text></navLabel><content src="text/c${n}.xhtml"/></navPoint>`;
	const file = zipOf({
		'META-INF/container.xml': container,
		'OEBPS/book.opf': opf(
			['c1', 'c2'],
			'<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
		),
		'OEBPS/toc.ncx': `<ncx><docTitle><text>Book</text></docTitle><navMap>${point(1, 'Chapitre 1')}${point(2, 'Chapitre 2 : Fin')}</navMap></ncx>`,
		'OEBPS/text/c1.xhtml': 'a'.repeat(300),
		'OEBPS/text/c2.xhtml': 'b'.repeat(100)
	});
	expect(await epubChapters(file)).toEqual([
		{ title: '', at: 0 },
		{ title: 'Fin', at: 0.75 }
	]);
});

it('is null for anything else', async () => {
	expect(await epubChapters(new Blob(['hello']))).toBeNull();
	expect(await epubChapters(zipOf({ 'a.txt': 'a' }))).toBeNull();
});
