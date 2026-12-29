/**
 * The long press menu on any work (#151): `use:workmenu` on a card (long press, right click, the
 * context menu key) opens the status menu of the "Reprendre" cards (`EntryMenu.svelte`), drawn by
 * `WorkMenu.svelte` in the app layout. The viewer's entry is fetched as the finger lands (the long
 * press leaves time for it), so the menu opens at once with the right choices.
 */
import { resolve } from '$app/paths';
import { SvelteSet } from 'svelte/reactivity';
import { haptic } from './haptics';
import type { EntryStatus, MediaType } from './labels';
import { longpress, type PressPoint } from './longpress';
import type { MenuEntry } from './server/work-menu';

/** A work shown on a card: in the catalogue (`mediaId`), or a provider result imported on use. */
export type MenuWork = {
	mediaId: number | null;
	type: MediaType;
	title: string;
	posterUrl?: string | null;
	provider?: string;
	externalId?: string;
};

/** A card's work in the catalogue, from any row that has these fields. */
export const workOf = (w: {
	mediaId: number;
	type: MediaType | string;
	title: string;
	posterUrl?: string | null;
}): MenuWork => ({
	mediaId: w.mediaId,
	type: w.type as MediaType,
	title: w.title,
	posterUrl: w.posterUrl
});

export type OpenMenu = {
	work: MenuWork;
	via: PressPoint['via'];
	anchor: DOMRect;
	returnTo: HTMLElement | null;
	/** The viewer's entry; null when the work is not in their library (or signed out). */
	entry: MenuEntry | null;
	/** Set aside with "Not for me" (#176). */
	dismissed: boolean;
	onchange?: (change: WorkChange) => void;
};

/** What a choice in the menu did: the work, imported meanwhile perhaps, and its new status. */
export type WorkChange = { mediaId: number; status: EntryStatus };

export const workMenu = $state<{
	open: OpenMenu | null;
	/** The work whose lists are shown (ListSheet.svelte). */
	lists: MenuWork | null;
	signedIn: boolean;
}>({
	open: null,
	lists: null,
	signedIn: false
});

/** The work in a query string, as `/entry` and `/entry/lists` read it. */
export const workQuery = (w: MenuWork) =>
	w.mediaId !== null
		? `media=${w.mediaId}`
		: `provider=${encodeURIComponent(w.provider ?? '')}&externalId=${encodeURIComponent(w.externalId ?? '')}`;

type Fetched = { mediaId: number | null; entry: MenuEntry | null; dismissed: boolean };
/** Entries fetched lately, by work: a few seconds, so a change made elsewhere shows. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache, never rendered
const cache = new Map<string, { at: number; entry: Promise<Fetched> }>();
const FRESH_MS = 5000;

function fetchEntry(work: MenuWork): Promise<Fetched> {
	const query = workQuery(work);
	const hit = cache.get(query);
	if (hit && performance.now() - hit.at < FRESH_MS) return hit.entry;
	const entry = fetch(`${resolve('entry')}?${query}`)
		.then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
		.then((d: Fetched) => ({ mediaId: d.mediaId, entry: d.entry, dismissed: !!d.dismissed }));
	// A failure is not kept: the next press asks again
	entry.catch(() => cache.delete(query));
	cache.set(query, { at: performance.now(), entry });
	return entry;
}

/** Whose lists have the work, asked as its menu opens so that the sheet comes up filled. */
let asked: { query: string; at: number; answer: Promise<Response> } | null = null;
export function fetchLists(work: MenuWork) {
	const query = workQuery(work);
	if (asked?.query !== query || performance.now() - asked.at > FRESH_MS)
		asked = {
			query,
			at: performance.now(),
			answer: fetch(`${resolve('entry/lists')}?${query}`)
		};
	const { answer } = asked;
	return answer.then((res) => res.clone());
}
/** The menu's "Add to a list": asked early, then the sheet itself. */
export function showLists(work: MenuWork, when: 'soon' | 'now') {
	if (when === 'now') return void (workMenu.lists = work);
	forgetLists();
	fetchLists(work).catch(() => {});
}
/** Changed there: asked again next time. */
export const forgetLists = () => (asked = null);

/**
 * Works set aside with "Not for me" on this page (#176), by `provider:externalId`: the home
 * shelves keep their first lists over reloads, so they leave these out themselves.
 */
export const dismissedHere = new SvelteSet<string>();

/** After a change: the next menu reads the entry again. */
export const forgetEntries = () => cache.clear();

/** The card's box at its normal size (it is still sunk by the long press when the menu opens). */
export function unscaled(card: HTMLElement) {
	const box = card.getBoundingClientRect();
	const k = 1 / (Number(getComputedStyle(card).scale) || 1);
	const [cx, cy, w, h] = [
		box.left + box.width / 2,
		box.top + box.height / 2,
		box.width,
		box.height
	];
	return new DOMRect(cx - (w * k) / 2, cy - (h * k) / 2, w * k, h * k);
}

export async function openWorkMenu(
	work: MenuWork,
	card: HTMLElement,
	via: PressPoint['via'],
	/** Shows a status change itself: the page data is then not reloaded (search results). */
	onchange?: (change: WorkChange) => void
) {
	const focused = document.activeElement;
	const returnTo =
		focused instanceof HTMLElement && card.contains(focused)
			? focused
			: (card.querySelector<HTMLElement>('a, button') ?? card);
	const anchor = unscaled(card);
	if (via === 'touch') haptic('tap');
	let fetched: Fetched = { mediaId: null, entry: null, dismissed: false };
	if (workMenu.signedIn)
		// Unreadable (offline): the menu offers adding, which changes the status if it is there
		fetched = await fetchEntry(work).catch(() => fetched);
	const dismissed =
		fetched.dismissed ||
		(!!work.provider && dismissedHere.has(`${work.provider}:${work.externalId}`));
	// A provider result imported since the card was drawn is that work from here on
	if (fetched.mediaId !== null) work = { ...work, mediaId: fetched.mediaId };
	workMenu.open = { work, via, anchor, returnTo, entry: fetched.entry, dismissed, onchange };
}

export type WorkMenuOptions = {
	work: MenuWork;
	disabled?: boolean;
	/** Presses starting on these keep their own behaviour (`longpress`'s default otherwise). */
	ignore?: string;
	onchange?: (change: WorkChange) => void;
};

/** Long press, right click or the context menu key on `node` opens the menu of `work`. */
export function workmenu(node: HTMLElement, options: WorkMenuOptions) {
	let opts = options;
	let press: ReturnType<typeof longpress> | null = null;
	// No native callout (link preview, image menu) on iOS, no text selection under the finger
	node.style.setProperty('-webkit-touch-callout', 'none');
	node.style.setProperty('-webkit-user-select', 'none');
	node.style.setProperty('user-select', 'none');

	const warm = () => {
		if (!opts.disabled && workMenu.signedIn) fetchEntry(opts.work).catch(() => {});
	};
	const sync = () => {
		if (opts.disabled) {
			press?.destroy();
			press = null;
		} else
			press ??= longpress(node, {
				ignore: opts.ignore,
				onpress: (at) => {
					if (!opts.disabled) openWorkMenu(opts.work, node, at.via, opts.onchange);
				}
			});
	};
	sync();
	// Pointer only: tabbing through a grid of cards would fetch every one
	node.addEventListener('pointerdown', warm);
	return {
		update(next: WorkMenuOptions) {
			opts = next;
			sync();
		},
		destroy() {
			press?.destroy();
			node.removeEventListener('pointerdown', warm);
		}
	};
}
