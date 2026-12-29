<script lang="ts">
	import type { MediaType } from '#lib/labels.ts';
	import { onImageError } from '#lib/img.ts';
	import { posterSeen, rememberPoster } from '#lib/recall.ts';

	// Hot-linked from the provider CDN (no re-hosting, see docs/v1-spec.md).
	let {
		src,
		title,
		type,
		class: cls = 'w-12 rounded-lg',
		delay = 0,
		main = false
	}: {
		src: string | null;
		title: string;
		type?: MediaType;
		class?: string;
		/** Delay of the fade-in (ms), to reveal a row one poster after the other. */
		delay?: number;
		/** The media page's own poster: the one a card's poster morphs into (#122). */
		main?: boolean;
	} = $props();

	// A poster that fails to load shows the title placeholder, like a work without poster (#119)
	let failed = $state<string | null>(null);
	const shown = $derived(src && failed !== src ? src : null);
	// Shown before in this tab (back on a page): at once, no fade, not even a frame without it
	const seen = $derived(posterSeen(shown));

	function fallback(img: HTMLImageElement) {
		const url = img.getAttribute('src');
		return onImageError(img, () => (failed = url));
	}

	// Fades in once loaded. Without a delay, images already loaded (cached, or before
	// hydration) show at once; without JavaScript nothing is hidden.
	function fadeIn(img: HTMLImageElement) {
		const loaded = () => rememberPoster(img.getAttribute('src'));
		if (img.complete && img.naturalWidth > 1) loaded();
		else img.addEventListener('load', loaded, { once: true });
		if (seen || (img.complete && !delay)) return;
		img.style.opacity = '0';
		img.style.transitionDelay = `${delay}ms`;
		// Next frame, so the transition starts from 0 even for a cached image
		const show = () =>
			requestAnimationFrame(() => {
				img.style.opacity = '';
				// The delay would also hold back the hover frame afterwards
				setTimeout(() => (img.style.transitionDelay = ''), delay + 300);
			});
		if (img.complete) {
			show();
			return;
		}
		img.addEventListener('load', show, { once: true });
		img.addEventListener('error', show, { once: true });
	}
</script>

{#if shown}
	<img
		src={shown}
		alt=""
		loading={seen ? 'eager' : 'lazy'}
		decoding={seen ? 'sync' : 'auto'}
		referrerpolicy="no-referrer"
		use:fadeIn
		use:fallback
		data-poster
		data-poster-main={main || undefined}
		class="{cls} aspect-[2/3] shrink-0 bg-surface-2 object-cover motion-safe:transition-opacity motion-safe:duration-300"
	/>
{:else}
	<div
		class="{cls} flex aspect-[2/3] shrink-0 items-end overflow-hidden bg-surface-2 p-1.5 font-display text-[11px] leading-tight font-bold text-muted"
		style:background-image={type
			? `linear-gradient(160deg, color-mix(in oklab, var(--c-${type}) 40%, var(--c-surface-2)), var(--c-surface-2) 75%)`
			: undefined}
		aria-hidden="true"
		data-poster
		data-poster-main={main || undefined}
	>
		{title.slice(0, 40)}
	</div>
{/if}
