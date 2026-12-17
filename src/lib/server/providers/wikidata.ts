// Wikidata (#173): the only open source linking works across providers, e.g. a film to the novel
// it is "based on" (P144), each side with its TMDB, AniList or Open Library id. One SPARQL request
// per work, no key; worker only, like every provider.
import type { MediaType } from '../../labels';
import { createRateLimiter, fetchJson, type Fetch, type RateLimiter } from './http';

const ENDPOINT = 'https://query.wikidata.org/sparql';

/** The Wikidata property holding each type's provider id. */
const ID_PROPERTY: Record<MediaType, string> = {
	movie: 'P4947', // TMDB movie ID
	tv: 'P4983', // TMDB TV series ID
	anime: 'P8729', // AniList anime ID
	manga: 'P8731', // AniList manga ID
	book: 'P648' // Open Library ID (works end in W, editions in M, authors in A)
};
const VARS = Object.entries(ID_PROPERTY) as [MediaType, string][];

/** A work the given one is based on, or one based on it, by its first provider id found. */
export type BasedOn = { relation: 'source' | 'adaptation'; type: MediaType; id: string };

type Binding = Record<string, { value: string } | undefined>;

export function createWikidataClient(opts: { fetch?: Fetch; limiter?: RateLimiter } = {}) {
	const fetch = opts.fetch ?? globalThis.fetch;
	const limiter = opts.limiter ?? createRateLimiter(30);
	return {
		async basedOn(type: MediaType, id: string): Promise<BasedOn[]> {
			const optional = VARS.map(([t, p]) => `OPTIONAL { ?rel wdt:${p} ?${t} }`).join(' ');
			const query = `SELECT ?rel ?kind ${VARS.map(([t]) => `?${t}`).join(' ')} WHERE {
				?w wdt:${ID_PROPERTY[type]} ${JSON.stringify(id)} .
				{ ?w wdt:P144 ?rel . BIND("source" AS ?kind) } UNION { ?rel wdt:P144 ?w . BIND("adaptation" AS ?kind) }
				${optional}
			} LIMIT 200`;
			const res = await fetchJson<{ results: { bindings: Binding[] } }>(
				'wikidata',
				`${ENDPOINT}?${new URLSearchParams({ query, format: 'json' })}`,
				{
					fetch,
					limiter,
					timeoutMs: 20_000,
					headers: { Accept: 'application/sparql-results+json' }
				}
			);
			// One row per combination of ids: one work per Wikidata item, its first id kept
			const out = new Map<string, BasedOn>();
			for (const b of res?.results.bindings ?? []) {
				const item = b.rel?.value;
				if (!item || out.has(item)) continue;
				const found = VARS.find(([t]) => {
					const v = b[t]?.value;
					return v && (t !== 'book' || /^OL\d+W$/.test(v));
				});
				if (found)
					out.set(item, {
						relation: b.kind?.value === 'source' ? 'source' : 'adaptation',
						type: found[0],
						id: b[found[0]]!.value
					});
			}
			return [...out.values()];
		}
	};
}
