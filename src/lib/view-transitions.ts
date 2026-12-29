/**
 * Page transitions (#122): pages cross-fade, and a card's poster flies into the media page's own
 * poster (and back). Only where the browser has View Transitions, never while swiping between
 * works (#97, the row slides on its own) nor under reduced motion.
 */
import { tick } from 'svelte';
import type { OnNavigate } from '$app/navigation';

const NAME = 'poster';
const MEDIA = '/(app)/media/[id]';

type Target = OnNavigate['to'] | OnNavigate['from'];
const mediaOf = (t: Target) => (t?.route.id === MEDIA ? t.params?.id : undefined);

function visible(el: Element) {
	const r = el.getBoundingClientRect();
	return r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
}

/** The poster of the first card on screen that links to this work. */
function cardPoster(href: string) {
	for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
		const h = a.getAttribute('href')!;
		if (h !== href && !h.startsWith(`${href}?`) && !h.startsWith(`${href}#`)) continue;
		const card = a.closest('li, article, [data-entry]') ?? a.parentElement;
		const poster = card?.querySelector<HTMLElement>('[data-poster]:not([data-poster-main])');
		if (poster && visible(poster)) return poster;
	}
	return null;
}

const mainPoster = () => document.querySelector<HTMLElement>('[data-poster-main]');
/** The poster box of the loading placeholder (MediaSkeleton), when it is on screen. */
const skeletonPoster = () => document.querySelector<HTMLElement>('[data-poster-skeleton]');
const motionOk = () =>
	!!document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches;

function name(el: HTMLElement | null) {
	if (el) el.style.viewTransitionName = NAME;
}
function clear() {
	for (const el of document.querySelectorAll<HTMLElement>('[data-poster], [data-poster-skeleton]'))
		if (el.style.viewTransitionName) el.style.viewTransitionName = '';
}

/** Once it is over, played or not: one cut short by the next (quick back and forth) is no error. */
function settle(transition: ViewTransition, done: () => void) {
	transition.ready.catch(() => {});
	transition.updateCallbackDone.catch(() => {});
	transition.finished.catch(() => {}).then(done);
}

/** `onNavigate` of the app layout. `hrefOf` gives a work's media page path. */
export function pageTransition(
	nav: OnNavigate,
	{ skip, hrefOf }: { skip: boolean; hrefOf: (id: string) => string }
) {
	if (
		skip ||
		!motionOk() ||
		// Same page, other filters or query: nothing to animate
		nav.from?.url.pathname === nav.to?.url.pathname
	)
		return;
	const to = mediaOf(nav.to);
	const from = mediaOf(nav.from);
	// Between two works (the browse arrows): a cross-fade only
	const morph = Boolean(to) !== Boolean(from);
	// A slow page showed its placeholder first: the card already flew into it (showSkeleton)
	if (morph) name(to ? (skeletonPoster() ?? cardPoster(hrefOf(to))) : mainPoster());
	return new Promise<void>((resolve) => {
		const transition = document.startViewTransition(async () => {
			resolve();
			await nav.complete;
			// The layout's effects (the loading placeholder leaving) flush after the navigation
			await tick();
			clear();
			if (morph) name(to ? mainPoster() : cardPoster(hrefOf(from!)));
		});
		settle(transition, clear);
	});
}

/**
 * The loading placeholder of a media page appears (`show`, after 150 ms): the card's poster
 * flies into the placeholder's poster box at once, then into the page's own when it arrives
 * (`pageTransition`), whatever the network's speed. `id`: the work opened, if known.
 */
export function showSkeleton(
	show: () => void,
	id: string | undefined,
	hrefOf: (id: string) => string
) {
	const card = id && motionOk() ? cardPoster(hrefOf(id)) : null;
	if (!card) return show();
	name(card);
	const transition = document.startViewTransition(async () => {
		clear();
		show();
		await tick();
		name(skeletonPoster());
	});
	// Kept named: the page's arrival moves it on to the real poster
	settle(transition, () => {
		for (const el of document.querySelectorAll<HTMLElement>('[data-poster]'))
			el.style.viewTransitionName = '';
	});
}
