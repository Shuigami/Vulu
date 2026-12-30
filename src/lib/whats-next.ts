/** Statuses of a work not started or gone through yet: null when it is not in the library. */
const OPEN = [null, 'planned', 'in_progress', 'paused'];

/**
 * Of a finished work's relations, what comes next and is still to watch or read: sequels, and
 * the parts of its saga released after it (undated ones too: not out yet).
 */
export const whatsNext = <
	T extends { relation: string; status: string | null; releaseDate?: string | null }
>(
	related: T[],
	released: string | null
) =>
	related.filter(
		(r) =>
			OPEN.includes(r.status) &&
			(r.relation === 'sequel' ||
				(r.relation === 'collection' && (!released || !r.releaseDate || r.releaseDate > released)))
	);
