import type { Db } from './db/index.ts';
import { isEntryStatus, type EntryStatus } from '../labels.ts';
import { updateEntry } from './library.ts';

/** A change made without a connection (#133), queued on the device and replayed here. */
export type OfflineAction =
	| { key: string; entryId: number; kind: 'increment' }
	| { key: string; entryId: number; kind: 'progress'; progress: number }
	| { key: string; entryId: number; kind: 'status'; status: EntryStatus };

export type ReplayResult = 'applied' | 'duplicate' | 'refused';

export const OFFLINE_MAX = 200;
const KEY = /^[A-Za-z0-9-]{8,64}$/;

/** Checks a posted queue: null when it is not a list of valid actions. */
export function parseOfflineActions(body: unknown): OfflineAction[] | null {
	if (!Array.isArray(body) || body.length > OFFLINE_MAX) return null;
	const actions: OfflineAction[] = [];
	for (const a of body as Record<string, unknown>[]) {
		if (!a || typeof a.key !== 'string' || !KEY.test(a.key)) return null;
		if (!Number.isSafeInteger(a.entryId) || (a.entryId as number) <= 0) return null;
		const entryId = a.entryId as number;
		if (a.kind === 'increment') actions.push({ key: a.key, entryId, kind: 'increment' });
		else if (
			a.kind === 'progress' &&
			Number.isInteger(a.progress) &&
			(a.progress as number) >= 0 &&
			(a.progress as number) <= 1_000_000
		)
			actions.push({ key: a.key, entryId, kind: 'progress', progress: a.progress as number });
		else if (a.kind === 'status' && isEntryStatus(a.status))
			actions.push({ key: a.key, entryId, kind: 'status', status: a.status });
		else return null;
	}
	return actions;
}

/**
 * Replays the queue in order, each action through `updateEntry` (its rules and journal) with the
 * dedup key `offline:<key>`: a queue sent twice (two tabs, a lost answer) applies each action once.
 */
export async function replayOffline(
	db: Db,
	userId: string,
	actions: OfflineAction[]
): Promise<Record<string, ReplayResult>> {
	const results: Record<string, ReplayResult> = {};
	for (const a of actions) {
		const r = await updateEntry(
			db,
			userId,
			a.entryId,
			a.kind === 'increment'
				? (e) => ({ progress: e.progress + 1 })
				: a.kind === 'progress'
					? { progress: a.progress }
					: { status: a.status },
			{ dedupKey: `offline:${a.key}` }
		);
		results[a.key] = r === 'duplicate' ? 'duplicate' : r ? 'applied' : 'refused';
	}
	return results;
}
