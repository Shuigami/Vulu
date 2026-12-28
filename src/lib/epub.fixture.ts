import { deflateRawSync } from 'node:zlib';

/** A small ZIP, for the unit and end-to-end tests. */
export function zipOf(files: Record<string, string>) {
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
export const container = `<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>`;
export const opf = (docs: string[], toc: string) =>
	`<package><manifest>${toc}${docs.map((d) => `<item id="${d}" href="text/${d}.xhtml"/>`).join('')}</manifest>
	<spine>${docs.map((d) => `<itemref idref="${d}"/>`).join('')}</spine></package>`;
