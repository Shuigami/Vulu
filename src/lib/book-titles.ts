// Book titles as catalogues write them: the same book is "L'Épée de la providence", "Sorceleur,
// T2" with that title as its subtitle, or "La Saga du Sorceleur T03 Le Baptême du feu". Pure and
// language-agnostic, shared by the book providers, the merge of duplicates and the volume strip.

/** A book's place in its series, as printed: "Sorceleur", 2. */
export type BookSeries = { name: string; number: number };

const words = (s: string) =>
	s
		.replace(/œ/gi, 'oe')
		.replace(/æ/gi, 'ae')
		.replace(/ł/gi, 'l')
		.replace(/ø/gi, 'o')
		.replace(/ß/g, 'ss')
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

const ARTICLE = /^(the|an?|les?|la|l|une?|der|die|das|el|los|las|il|lo|gli) (?=.)/;

/** What two spellings of one title share: no case, accents, punctuation or leading article. */
export const titleKey = (title: string) => words(title).replace(ARTICLE, '');

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50 };
function numberOf(raw: string): number | null {
	if (/^\d{1,3}$/.test(raw)) return Number(raw) || null;
	const digits = [...raw.toLowerCase()].map((c) => ROMAN[c]);
	if (!digits.length || digits.some((d) => !d)) return null;
	return digits.reduce((n, d, i) => n + (d < (digits[i + 1] ?? 0) ? -d : d), 0);
}

// "Tome 2", "T02", "vol. 3", "Livre II", "#4": a word for the volume is required, so "1984" or
// "Fahrenheit 451" are never taken for one; Roman numerals end the title or take punctuation
// ("Livre II - …", not "The Book I Read")
const VOLUME =
	'(?:tome|tom|tomo|t|volume|volumen|vol|book|livre|libro|band|bd|part|partie|teil|#)\\.?\\s*(\\d{1,3}(?![\\p{L}\\p{N}])(?!\\s*[-–&]\\s*\\d)|[ivxl]{1,6}(?=\\s*(?:$|[-–—:.,;)\\]])))';
const IN_TITLE = new RegExp(`^(.+?)[\\s,.:;(\\[–—-]+${VOLUME}[\\s,.:;)\\]–—-]*(.*)$`, 'iu');
// "L'Assassin royal - 13 - Adieux et retrouvailles": the number alone, between dashes
const BETWEEN_DASHES = /^(.+?)\s+[–—-]\s*(\d{1,3})\s*[–—-]\s+(.+)$/u;
const LEADING = new RegExp(`^${VOLUME}[\\s,.:;)\\]–—-]*(.*)$`, 'iu');

/**
 * A title told apart from its series: "Sorceleur, T2" with the subtitle "L'Épée de la
 * providence" is that title, volume 2 of Sorceleur. A volume without a title of its own keeps
 * the whole ("Frieren - Tome 02").
 */
export function parseTitle(
	title: string,
	subtitle?: string | null
): { title: string; series: BookSeries | null } {
	const full = title.trim();
	const sub = subtitle?.trim() ?? '';
	const inTitle = IN_TITLE.exec(full) ?? BETWEEN_DASHES.exec(full);
	if (inTitle) {
		const number = numberOf(inTitle[2]);
		if (number) {
			const own = inTitle[3].trim() || LEADING.exec(sub)?.[2]?.trim() || sub;
			return { title: own || full, series: { name: inTitle[1].trim(), number } };
		}
	}
	const inSubtitle = LEADING.exec(sub);
	const number = inSubtitle && numberOf(inSubtitle[1]);
	if (inSubtitle && number)
		return { title: inSubtitle[2].trim() || `${full} ${number}`, series: { name: full, number } };
	return { title: full, series: null };
}

/** The key of a series' name: "Le Sorceleur" and "La saga du Sorceleur" are "Sorceleur". */
export const seriesKey = (name: string) =>
	titleKey(
		titleKey(name).replace(/^(saga|serie|series|cycle|trilogie|trilogy) (of |du |de |des |d )?/, '')
	);

/** Box sets and omnibuses hold several books: never merged with one of them. */
const SEVERAL =
	/\b(collection|coffret|box ?set|boxed set|books? set|omnibus|integrale|complete (series|saga|trilogy)|\d+ (books|livres|tomes|volumes))\b|\b(books|livres|tomes|vols|volumes)\b.*\d|\b\d{1,2} ?[-–&] ?\d{1,2}\b/;
export const isSeveral = (title: string) =>
	SEVERAL.test(
		title
			.replace(/[^\p{L}\p{N}&–-]+/gu, ' ')
			.normalize('NFD')
			.replace(/\p{M}/gu, '')
			.toLowerCase()
	);

/** Whether an author's surname ("Sapkowski") is in one of these names ("Andrzej Sapkowski"). */
export function hasAuthor(names: string[], surname: string) {
	const s = words(surname);
	return !!s && names.some((n) => ` ${words(n)} `.includes(` ${s} `));
}
/** The surname of "Andrzej Sapkowski" or "Sapkowski, Andrzej". */
export const surnameOf = (name: string) =>
	name.includes(',') ? name.split(',')[0].trim() : (name.trim().split(/\s+/).at(-1) ?? '');

/** Whether every word searched for is in one of these texts. */
export function hasWords(query: string, texts: (string | null | undefined)[]) {
	const all = words(texts.filter(Boolean).join(' '));
	return words(query)
		.split(' ')
		.every((w) => all.includes(w));
}

/** An ISBN as 13 digits (ISBN-10 converted), null when its check digit is wrong. */
export function isbn13(raw: string | null | undefined): string | null {
	const s = (raw ?? '').replace(/[\s-]/g, '').toUpperCase();
	if (/^97[89]\d{10}$/.test(s)) return checkDigit(s.slice(0, 12)) === s[12] ? s : null;
	if (!/^\d{9}[\dX]$/.test(s)) return null;
	const sum = [...s].reduce((n, c, i) => n + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
	if (sum % 11) return null;
	const body = `978${s.slice(0, 9)}`;
	return body + checkDigit(body);
}
const checkDigit = (body: string) =>
	String((10 - ([...body].reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10);
