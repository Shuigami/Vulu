import { expect, it } from 'vitest';
import { epubChapters } from './epub';
import { container, opf, zipOf } from './epub.fixture';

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
