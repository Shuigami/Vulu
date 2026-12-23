/**
 * Offline progress (#133): a +1 or a status change made without a connection is kept on the
 * device (localStorage) and replayed by `/sync` when the connection is back, at the next app
 * open, or right away. Each action has its own key, so a replay sent twice applies it once.
 */
import { resolve } from '$app/paths';
import type { EntryStatus } from './labels';

export type QueuedAction =
	| { key: string; entryId: number; kind: 'increment' }
	| { key: string; entryId: number; kind: 'progress'; progress: number }
	| { key: string; entryId: number; kind: 'status'; status: EntryStatus };

const KEY = 'vulu:offline-queue';

function read(): QueuedAction[] {
	try {
		const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
		return Array.isArray(v) ? v : [];
	} catch {
		return [];
	}
}

/** The actions waiting for the connection (read once in the browser, then kept in step). */
export const offline = $state<{ queue: QueuedAction[]; syncing: boolean }>({
	queue: [],
	syncing: false
});

function save() {
	try {
		localStorage.setItem(KEY, JSON.stringify(offline.queue));
	} catch {
		// Private mode or full: kept for this page only
	}
}

/** True when the device says it has no connection: the change is queued instead of posted. */
export const isOffline = () => typeof navigator !== 'undefined' && !navigator.onLine;

type NewAction =
	| { entryId: number; kind: 'increment' }
	| { entryId: number; kind: 'progress'; progress: number }
	| { entryId: number; kind: 'status'; status: EntryStatus };

export function enqueue(action: NewAction) {
	offline.queue.push({ ...action, key: crypto.randomUUID() } as QueuedAction);
	save();
}

/** +1s waiting for an entry, added to the progress shown. */
export const queuedIncrements = (entryId: number) =>
	offline.queue.filter((a) => a.entryId === entryId && a.kind === 'increment').length;

/** The page typed offline for a book, if any. */
export const queuedProgress = (entryId: number) =>
	offline.queue.findLast((a) => a.entryId === entryId && a.kind === 'progress') as
		{ progress: number } | undefined;

/** The last status waiting for an entry, if any. */
export function queuedStatus(entryId: number): EntryStatus | null {
	for (let i = offline.queue.length - 1; i >= 0; i--) {
		const a = offline.queue[i];
		if (a.entryId === entryId && a.kind === 'status') return a.status;
	}
	return null;
}

export const isQueued = (entryId: number) => offline.queue.some((a) => a.entryId === entryId);

/**
 * Sends the queue. `onSynced` runs after the server applied it (reload the page data there),
 * before the actions leave the queue, so the progress shown never counts them twice or not at
 * all. Returns how many the server refused (entry gone): those are dropped.
 */
export async function flush(onSynced: () => Promise<unknown>): Promise<number> {
	if (offline.syncing || isOffline()) return 0;
	offline.queue = read();
	if (!offline.queue.length) return 0;
	offline.syncing = true;
	const sent = offline.queue.slice(0, 200);
	try {
		const res = await fetch(resolve('sync'), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(sent)
		});
		// Signed out (401) or a malformed queue (400): nothing will ever apply it
		if (res.status === 400 || res.status === 401) {
			drop(sent);
			return sent.length;
		}
		if (!res.ok) return 0;
		const results = (await res.json()) as Record<string, string>;
		await onSynced();
		drop(sent);
		return sent.filter((a) => results[a.key] === 'refused').length;
	} catch {
		// Still no connection: the next `online` event tries again
		return 0;
	} finally {
		offline.syncing = false;
	}
}

function drop(sent: QueuedAction[]) {
	const keys = new Set(sent.map((a) => a.key));
	offline.queue = read().filter((a) => !keys.has(a.key));
	save();
}

/** Reads the device's queue (app layout, on mount). */
export function loadQueue() {
	offline.queue = read();
}
