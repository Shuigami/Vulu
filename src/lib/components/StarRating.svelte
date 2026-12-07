<script lang="ts">
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);
	/** Five stars counted in halves: `rated` is 0 (not rated) to 10 half-stars. */
	let {
		rated,
		onrate,
		size = 30
	}: { rated: number; onrate: (halves: number) => void; size?: number } = $props();

	let hovered = $state(0);
	const halves = $derived(hovered || rated);

	// Touch: half stars are small, so sliding a finger along the row previews and sets the rating.
	// A plain tap still goes through the buttons' click.
	let startX: number | null = null;
	let dragging = false;
	let skipClick = false;
	const halvesAt = (e: PointerEvent) => {
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		return Math.min(10, Math.max(1, Math.ceil(((e.clientX - box.left) / box.width) * 10)));
	};
	const endDrag = () => {
		startX = null;
		dragging = false;
		hovered = 0;
	};
</script>

<!-- data-no-swipe: sliding along the stars rates, it does not open another work -->
<div
	class="flex touch-pan-y text-line"
	data-no-swipe
	role="group"
	aria-label={m.stars.group}
	onpointerleave={(e) => e.pointerType === 'mouse' && (hovered = 0)}
	onpointerdown={(e) => {
		skipClick = false;
		if (e.pointerType !== 'mouse') startX = e.clientX;
	}}
	onpointermove={(e) => {
		if (startX === null || (!dragging && Math.abs(e.clientX - startX) < 8)) return;
		dragging = true;
		hovered = halvesAt(e);
	}}
	onpointerup={() => {
		if (dragging) {
			skipClick = true;
			if (hovered !== rated) onrate(hovered);
		}
		endDrag();
	}}
	onpointercancel={endDrag}
>
	{#each [1, 2, 3, 4, 5] as i (i)}
		{@const fill = Math.min(2, Math.max(0, halves - 2 * (i - 1)))}
		<!-- Star i: a grey star, the accent star clipped to 0, 50 or 100 %, and two
			 invisible half buttons on top (left = i - 0.5, right = i) -->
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
			{#each [2 * i - 1, 2 * i] as h (h)}
				<!-- No ripple: it would fill a rectangle taller than the star -->
				<button
					type="button"
					data-no-ripple
					class="absolute -inset-y-2 w-1/2 cursor-pointer rounded {h % 2 ? 'left-0' : 'right-0'}"
					aria-label={m.stars.half(h / 2)}
					aria-pressed={h === rated}
					onpointerenter={(e) => e.pointerType === 'mouse' && (hovered = h)}
					onclick={() => (skipClick ? (skipClick = false) : onrate(h))}
				></button>
			{/each}
		</span>
	{/each}
</div>
