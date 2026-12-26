// A shelf whose lists arrive one by one (`StreamedShelf.svelte`).
type Work = { provider: string; externalId: string; mediaId: number | null };
export const workKey = (w: Work) => `${w.provider}:${w.externalId}`;

/**
 * The shelf once more lists have arrived: the first `seen` works of `shown` stay where they are,
 * the others follow list by list (`parts`, best first, null while awaited), each work once.
 */
export function growShelf<T extends Work>(
	shown: T[],
	seen: number,
	parts: (T[] | null)[],
	max = 18
): T[] {
	const out = shown.slice(0, seen);
	const keys = new Set(out.map(workKey));
	const ids = new Set(out.map((w) => w.mediaId));
	for (const w of parts.flatMap((p) => p ?? [])) {
		if (out.length >= max) break;
		// Seasons of one franchise are one catalogue work
		if (keys.has(workKey(w)) || (w.mediaId !== null && ids.has(w.mediaId))) continue;
		keys.add(workKey(w));
		ids.add(w.mediaId);
		out.push(w);
	}
	return out;
}
