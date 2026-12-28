// Titles of a table of contents, typed by hand (Open Library) or by a publisher (EPUB).

/** Pages that are not chapters. */
export const APPARATUS =
	/^(title ?page|half ?title|cover(?! )|couverture|page de titre|faux[- ]titre|mentions l[ée]gales|copyright|contents|table of|table des|sommaire|dedication|d[ée]dicace|epigraph|acknowledg|remerciements|about the|[àa] propos|also by|du m[êe]me|(?:book|part|partie|livre|tome|volume) (?:[ivx\d]+|one|two|three|four|five)$|notes?( on\b.*)?$|index$|bibliograph|glossa|appendi|annexe|terminology|cartograph|maps?$|cartes?$|further reading|reading group|advert)/i;
/** "Chapter 2 -", "2.", "ROZDZIAŁ 2", "XII." before the title. */
const NUMBERING =
	/^(?:(?:chapter|chapitre|chap\.?|kapitel|cap[íi]tulo|capitolo|rozdzia[łl]|hoofdstuk)\s+(?:\d+|[ivxlc]+)\b|\d+(?=[.:)\s–—-])|[ivxlc]+(?=[.:)]))[\s.:)–—-]*/iu;

/** A chapter's title without its number; empty when it is only a number. */
export const cleanChapter = (raw: string) =>
	raw
		.replace(NUMBERING, '')
		.replace(/[\s–—-]+$/, '')
		.trim();
