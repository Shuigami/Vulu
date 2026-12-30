const normalize = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();

/**
 * How well a title answers a search: 3 exact, 2 starts with the query, 1 contains it as
 * whole words, 0 otherwise. Accent, case and punctuation insensitive.
 */
export function relevance(query: string, title: string) {
	const q = normalize(query);
	const t = normalize(title);
	if (!q) return 0;
	if (t === q) return 3;
	if (t.startsWith(`${q} `)) return 2;
	return ` ${t} `.includes(` ${q} `) ? 1 : 0;
}

/** Titles of a later season, part or volume ("Season 2", "2nd Season", "Part 2", "II"). */
const SEQUEL =
	/\b(season|saison|part|partie|cour|tome|vol|volume) \d+\b|\b\d+(st|nd|rd|th) season\b| (ii|iii|iv)$/;
export const isSequel = (title: string) => SEQUEL.test(normalize(title));

/** Latin-script queries ("frieren") rank titles in other scripts ("葬送のフリーレン") lower. */
const LATIN = /\p{Script=Latin}/u;

/**
 * How noisy a result looks, on top of its relevance: no poster, or a title in another script
 * than a Latin query. Items without a `posterUrl` field are not judged on it.
 */
const noise = (query: string, item: { title: string; posterUrl?: string | null }) =>
	+('posterUrl' in item && !item.posterUrl) + +(LATIN.test(query) && !LATIN.test(item.title));

/** From how many votes (see `SearchResult.votes`) a work is well known; each provider's scale. */
const WELL_KNOWN = { tmdb: 200, anilist: 5000, openlibrary: 50 };
/** A provider result many people know: shown before obscure works of the same title. */
export const isWellKnown = (r: { provider?: string | null; votes?: number }) =>
	(r.votes ?? 0) >= (WELL_KNOWN[r.provider as keyof typeof WELL_KNOWN] ?? Infinity);

/**
 * Sorted copy, most relevant first, then cleaner results (poster, same script as the query),
 * then works before their sequels; other ties keep their order (providers rank them already).
 */
export const byRelevance = <T extends { title: string; posterUrl?: string | null }>(
	query: string,
	items: T[]
) =>
	items
		.map((item, i) => ({
			item,
			i,
			r: relevance(query, item.title),
			noise: noise(query, item),
			sequel: +isSequel(item.title)
		}))
		.sort((a, b) => b.r - a.r || a.noise - b.noise || a.sequel - b.sequel || a.i - b.i)
		.map((x) => x.item);

/** "Frieren - Tome 02", "葬送のフリーレン 12", "Dune vol. 3": the series and the volume number. */
const VOLUME = /^(.+?) (?:(?:tome|t|vol|volume|book|livre|band) )?(\d{1,3})$/;
export function volumeOf(title: string) {
	const m = VOLUME.exec(normalize(title));
	return m ? { series: m[1], number: Number(m[2]) } : null;
}

/**
 * Books that are numbered volumes of one series (Open Library lists every volume and edition)
 * collapse into one result, at the place of the first one: the first volume with a cover,
 * with `volumes` set to their count (1 for every other result) and `group` to the volumes in
 * order, one per number (the one with a cover first), for browsing them (#137).
 */
export function groupVolumes<T extends { title: string; type: string; posterUrl?: string | null }>(
	items: T[]
): (T & { volumes: number; group: T[] })[] {
	const series = new Map<string, { item: T; number: number }[]>();
	for (const item of items) {
		const v = item.type === 'book' ? volumeOf(item.title) : null;
		if (v) series.set(v.series, [...(series.get(v.series) ?? []), { item, number: v.number }]);
	}
	const out: (T & { volumes: number; group: T[] })[] = [];
	const done = new Set<string>();
	for (const item of items) {
		const v = item.type === 'book' ? volumeOf(item.title) : null;
		const group = v ? series.get(v.series)! : null;
		if (!v || !group || group.length < 2) {
			out.push({ ...item, volumes: 1, group: [] });
			continue;
		}
		if (done.has(v.series)) continue;
		done.add(v.series);
		const first = (list: typeof group) =>
			list.reduce<(typeof group)[number] | null>(
				(best, x) => (!best || x.number < best.number ? x : best),
				null
			);
		const pick = first(group.filter((x) => x.item.posterUrl)) ?? first(group)!;
		// Counted per number: two editions of one volume are not two volumes
		const ordered = inOrder(group);
		out.push({ ...pick.item, volumes: ordered.length, group: ordered });
	}
	return out;
}

/** One volume per number, in order; among editions of a number, the first with a cover. */
function inOrder<T extends { posterUrl?: string | null }>(group: { item: T; number: number }[]) {
	const byNumber = new Map<number, T>();
	for (const { item, number } of group) {
		const kept = byNumber.get(number);
		if (!kept || (!kept.posterUrl && item.posterUrl)) byNumber.set(number, item);
	}
	return [...byNumber.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item);
}

/**
 * The few provider results worth suggesting while typing: works many people know first, then
 * those whose title (or original title: "The Wire" is "Sur écoute" in French) answers the query,
 * best first; when none does, the provider's first ones.
 */
export function bestOf<
	T extends {
		title: string;
		originalTitle?: string | null;
		posterUrl?: string | null;
		provider?: string | null;
		votes?: number;
	}
>(query: string, items: T[], n: number) {
	const good = items.filter((r) => suggestionRank(query, r) > 0);
	return byRelevance(query, good.length ? good : items)
		.sort((a, b) => suggestionRank(query, b) - suggestionRank(query, a))
		.slice(0, n);
}

/** Known works before the others, then how well the title, original or not, answers (0: not at all). */
export const suggestionRank = (
	query: string,
	r: { title: string; originalTitle?: string | null; provider?: string | null; votes?: number }
) =>
	(isWellKnown(r) ? 10 : 0) +
	Math.max(relevance(query, r.title), relevance(query, r.originalTitle ?? ''));
