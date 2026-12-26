// Letterboxd data export (Settings > Import & Export > Export your data): a ZIP of CSV files.
// Films carry no TMDB id (their URIs are boxd.it short links): the worker matches title and year.
import { inflateRawSync } from 'node:zlib';
import { parseCsv } from './goodreads';
import { ImportError, type ImportItem } from './types';

const FILES = ['watchlist.csv', 'watched.csv', 'diary.csv', 'ratings.csv'] as const;
type LetterboxdFiles = Partial<Record<(typeof FILES)[number], string>>;

const MAX_ENTRY_BYTES = 20 * 1024 * 1024;

/**
 * Reads the top-level files named in `wanted` from a ZIP archive (stored or deflated); with
 * `nested`, in any folder of it.
 * shortcut: no ZIP64 nor CRC check; fine for Letterboxd exports, use a library if other
 * sources need ZIP files.
 */
export function unzip(zip: Buffer, wanted: readonly string[], nested = false): Map<string, Buffer> {
	const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
	if (eocd < 0) throw new ImportError('zipUnreadable');
	const count = zip.readUInt16LE(eocd + 10);
	let at = zip.readUInt32LE(eocd + 16);
	const files = new Map<string, Buffer>();
	for (let i = 0; i < count; i++) {
		if (zip.readUInt32LE(at) !== 0x02014b50) throw new ImportError('zipUnreadable');
		const method = zip.readUInt16LE(at + 10);
		const size = zip.readUInt32LE(at + 20);
		const nameLength = zip.readUInt16LE(at + 28);
		const local = zip.readUInt32LE(at + 42);
		const path = zip.toString('utf8', at + 46, at + 46 + nameLength);
		const name = nested ? path.slice(path.lastIndexOf('/') + 1) : path;
		at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
		if (!wanted.includes(name)) continue;
		// Sizes come from the central directory: local headers may defer them to a data descriptor
		const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
		const data = zip.subarray(start, start + size);
		if (method === 0) files.set(name, data);
		else if (method === 8) {
			try {
				files.set(name, inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES }));
			} catch {
				throw new ImportError('zipTooLarge');
			}
		} else throw new ImportError('zipUnreadable');
	}
	return files;
}

/** Accepts the export ZIP as downloaded, or its CSV files (some browsers unzip downloads). */
export async function readExportFiles<T extends string>(
	uploads: File[],
	wanted: readonly T[],
	nested = false
): Promise<Partial<Record<T, string>>> {
	const out: Partial<Record<T, string>> = {};
	for (const file of uploads) {
		const bytes = Buffer.from(await file.arrayBuffer());
		if (bytes.readUInt32LE(0) === 0x04034b50) {
			for (const [name, data] of unzip(bytes, wanted, nested)) out[name as T] = String(data);
		} else {
			const name = wanted.find((f) => file.name.toLowerCase() === f);
			if (name) out[name] = bytes.toString('utf8');
		}
	}
	return out;
}
export const readLetterboxdFiles = (uploads: File[]): Promise<LetterboxdFiles> =>
	readExportFiles(uploads, FILES);

/** Turns the export's CSV files into import rows; throws an ImportError when none is found. */
export function parseLetterboxd(files: LetterboxdFiles): ImportItem[] {
	if (!FILES.some((f) => files[f])) {
		throw new ImportError('letterboxdNoFiles');
	}
	const items = new Map<string, ImportItem>();
	/** One row per film, keyed by name and year (diary URIs point to the log, not the film). */
	const film = (row: Record<string, string>) => {
		const title = row.Name?.trim();
		if (!title) return null;
		const year = Number(row.Year) || null;
		const key = `${title.toLowerCase()}|${year}`;
		let item = items.get(key);
		if (!item) {
			item = {
				label: year ? `${title} (${year})` : title,
				type: 'movie',
				search: { title, year },
				entry: {
					status: 'planned',
					progress: 0,
					progressSecondary: 0,
					score: null,
					startedOn: null,
					completedOn: null,
					repeatCount: 0,
					review: null,
					notes: null
				}
			};
			items.set(key, item);
		}
		return item.entry;
	};
	const rows = (name: keyof LetterboxdFiles) => {
		const text = files[name];
		if (!text) return [];
		const [header, ...data] = parseCsv(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
		return data.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
	};
	const day = (v: string | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? v! : null);
	const seen = (row: Record<string, string>, date: string | null) => {
		const e = film(row);
		if (!e) return null;
		e.status = 'completed';
		if (date && (!e.completedOn || date > e.completedOn)) e.completedOn = date;
		return e;
	};

	for (const r of rows('watchlist.csv')) film(r);
	const logs = new Map<ImportItem['entry'], number>();
	for (const r of rows('diary.csv')) {
		const e = seen(r, day(r['Watched Date']) ?? day(r.Date));
		if (e) logs.set(e, (logs.get(e) ?? 0) + 1);
	}
	for (const [e, n] of logs) e.repeatCount = n - 1;
	// Films marked seen without a diary entry: the day they were marked is the best date there is
	// (better than the import day, which would sit in this month's stats and "seen recently")
	for (const r of rows('watched.csv')) {
		const e = seen(r, null);
		if (e && !e.completedOn) e.completedOn = day(r.Date);
	}
	for (const r of rows('ratings.csv')) {
		const e = seen(r, null); // rated means seen
		const stars = Number(r.Rating);
		if (e && stars > 0) e.score = Math.round(stars * 20); // 0.5 to 5 stars -> out of 100
	}
	return [...items.values()];
}
