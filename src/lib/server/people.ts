// Person pages (#159): someone's works from their provider (through the worker), linked to the
// catalogue and to the viewer's library. Nothing about people is stored but the provider cache.
import { and, eq, inArray } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import type { Db } from './db';
import { libraryEntries } from './db/schema';
import { keyOf, knownIds, oncePerWork, type DiscoverItem } from './discover';
import { QUEUES, requestJob, type PersonOutput } from './jobs';
import {
	PERSON_IDS,
	PERSON_ROLES,
	type Person,
	type PersonProvider,
	type PersonRole
} from './providers/types';

/** A provider and id from the URL, checked: null when they cannot be a person's. */
export function personKey(provider: string, id: string): PersonProvider | null {
	return provider in PERSON_IDS && PERSON_IDS[provider as PersonProvider].test(id)
		? (provider as PersonProvider)
		: null;
}

export type PersonWork = DiscoverItem & {
	character: string | null;
	/** The viewer's entry, when the work is in their library. */
	status: string | null;
	score: number | null;
};

/**
 * Groups someone's works by role (in `PERSON_ROLES` order), each work marked with the viewer's
 * entry. Pure, so it is easy to test.
 */
export function groupWorks(
	works: Person['works'],
	known: Map<string, number>,
	entries: Map<number, { status: string; score: number | null }>
) {
	const groups = new Map<PersonRole, PersonWork[]>();
	for (const w of works) {
		if (w.isAdult) continue;
		const mediaId = known.get(keyOf(w)) ?? null;
		const entry = mediaId === null ? undefined : entries.get(mediaId);
		const list = groups.get(w.role) ?? [];
		list.push({ ...w, mediaId, status: entry?.status ?? null, score: entry?.score ?? null });
		groups.set(w.role, list);
	}
	return PERSON_ROLES.filter((r) => groups.has(r)).map((role) => ({
		role,
		// Seasons of one anime franchise are one work here
		works: oncePerWork(groups.get(role)!)
	}));
}

/** Someone's page; null when the provider does not know them. */
export async function personPage(
	db: Db,
	boss: PgBoss,
	provider: PersonProvider,
	id: string,
	viewerId: string
) {
	const { person } = await requestJob<PersonOutput>(boss, QUEUES.person, { provider, id }, 15000);
	if (!person) return null;
	const known = await knownIds(db, person.works);
	const ids = [...new Set(known.values())];
	const rows = ids.length
		? await db
				.select({
					mediaId: libraryEntries.mediaId,
					status: libraryEntries.status,
					score: libraryEntries.score
				})
				.from(libraryEntries)
				.where(and(eq(libraryEntries.userId, viewerId), inArray(libraryEntries.mediaId, ids)))
		: [];
	const { works, ...about } = person;
	return {
		...about,
		groups: groupWorks(works, known, new Map(rows.map((r) => [r.mediaId, r])))
	};
}
