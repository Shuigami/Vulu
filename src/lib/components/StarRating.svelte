<script lang="ts">
	import { haptic } from '#lib/haptics.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);
	/** Five stars counted in halves: `rated` is 0 (not rated) to 10 half-stars. */
	let {
		rated,
		onrate,
		size = 30
	}: { rated: number; onrate: (halves: number) => void; size?: number } = $props();

	/** Previewed: the star under the mouse, or what the slide has reached. */
	let hovered = $state(0);
	const halves = $derived(hovered || rated);

	// As on Letterboxd: a star gives itself whole wherever it is tapped, and sliding from it goes by
	// half stars, one per half star's width, so a small slide left or right is always a half.
	const SLOP = 8;
	let from: { x: number; halves: number } | null = null;
	let sliding = $state(false);
	let skipClick = false;

	function down(e: PointerEvent) {
		skipClick = false;
		if (!e.isPrimary || e.button !== 0) return;
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const star = Math.min(5, Math.max(1, Math.ceil((e.clientX - box.left) / size)));
		from = { x: e.clientX, halves: star * 2 };
	}
	function move(e: PointerEvent) {
		// Let go elsewhere before sliding
		if (from && e.pointerType === 'mouse' && !e.buttons) end();
		if (!from) return;
		const dx = e.clientX - from.x;
		if (!sliding) {
			if (Math.abs(dx) < SLOP) return;
			sliding = true;
			(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		}
		const next = Math.min(10, Math.max(1, from.halves + Math.round(dx / (size / 2))));
		if (next !== hovered) haptic('tap');
		hovered = next;
	}
	function up() {
		if (sliding) {
			// The click that follows, if any, is the end of the slide
			skipClick = true;
			setTimeout(() => (skipClick = false), 300);
			if (hovered !== rated) onrate(hovered);
		}
		end();
	}
	function end() {
		from = null;
		sliding = false;
		hovered = 0;
	}
	/** Keyboard: the arrows go by halves (and not to the next work, on pages that listen to them). */
	function keydown(e: KeyboardEvent) {
		const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
		if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
		e.preventDefault();
		e.stopPropagation();
		const next = Math.min(10, Math.max(1, rated + step));
		if (next !== rated) onrate(next);
	}
</script>

<!-- data-no-swipe: sliding along the stars rates, it does not open another work -->
<div
	class="relative flex touch-pan-y text-line select-none"
	data-no-swipe
	role="group"
	aria-label={m.stars.group}
	onpointerleave={(e) => e.pointerType === 'mouse' && !sliding && (hovered = 0)}
	onpointerdown={down}
	onpointermove={move}
	onpointerup={up}
	onpointercancel={end}
>
	{#each [1, 2, 3, 4, 5] as i (i)}
		{@const fill = Math.min(2, Math.max(0, halves - 2 * (i - 1)))}
		<!-- Star i: a grey star, the accent star clipped to 0, 50 or 100 %, and an
			 invisible button on top -->
		<span class="relative block p-0.5" style:width="{size}px" style:height="{size}px">
			{#each [false, true] as accent (accent)}
				<span
					class="absolute inset-0.5 overflow-hidden {accent ? 'text-accent' : ''}"
					style:width={accent ? `calc((100% - 4px) * ${fill / 2})` : undefined}
					><svg
						aria-hidden="true"
						viewBox="0 0 24 24"
						fill="currentColor"
						class="max-w-none"
						width={size - 4}
						height={size - 4}
						><polygon
							points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3"
						></polygon></svg
					></span
				>
			{/each}
			<!-- No ripple: it would fill a rectangle taller than the star -->
			<button
				type="button"
				data-no-ripple
				class="absolute inset-x-0 -inset-y-2 cursor-pointer rounded"
				aria-label={m.stars.half(i)}
				aria-pressed={2 * i === rated}
				onpointerenter={(e) => e.pointerType === 'mouse' && !sliding && (hovered = 2 * i)}
				onkeydown={keydown}
				onclick={() => (skipClick ? (skipClick = false) : onrate(2 * i))}
			></button>
		</span>
	{/each}
	<!-- No star is pressed at a half: said here -->
	{#if rated % 2}<span class="sr-only">{m.stars.half(rated / 2)}</span>{/if}
</div>
