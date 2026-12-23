<script lang="ts">
	// A ruler of a book's pages under a fixed cursor: it scrolls like any strip (finger, trackpad,
	// a mouse drag), and the page under the cursor is the one reached. Chapters show where they start.
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	type Props = {
		page: number;
		/** The book's page count; null: the ruler runs well past the page. */
		pages: number | null;
		/** Where chapters start, in order. */
		starts: { page: number; label: string }[];
		onmove: (page: number) => void;
		/** The finger or the mouse let go, a key was pressed. */
		onsettle?: () => void;
	};
	let { page, pages, starts, onmove, onsettle }: Props = $props();

	/** Pixels per page. */
	const STEP = 6;
	// Without a count it grows as the reader moves on, a hundred pages at a time
	const max = $derived(pages ?? (Math.floor(page / 100) + 3) * 100);
	const near = (n: number) => Math.max(0, Math.min(max, n));

	let rail = $state<HTMLDivElement>();
	// Moved from outside (typed, +1, undone): the ruler goes there. Under the finger it already is.
	$effect(() => {
		if (rail && Math.round(rail.scrollLeft / STEP) !== page) rail.scrollLeft = page * STEP;
	});
	let hold: { x: number; left: number } | null = $state(null);
	const keys: Record<string, (p: number) => number> = {
		ArrowLeft: (p) => p - 1,
		ArrowDown: (p) => p - 1,
		ArrowRight: (p) => p + 1,
		ArrowUp: (p) => p + 1,
		PageDown: (p) => p - 10,
		PageUp: (p) => p + 10,
		Home: () => 0,
		End: (p) => pages ?? p
	};
</script>

<div class="relative" data-no-swipe>
	<div
		bind:this={rail}
		role="slider"
		tabindex="0"
		aria-label={m.books.ruler}
		aria-valuemin={0}
		aria-valuemax={max}
		aria-valuenow={page}
		aria-valuetext={m.books.page(page)}
		data-no-haptic
		class="[scrollbar-width:none] overflow-x-auto overflow-y-hidden overscroll-x-contain outline-offset-[-2px] select-none [&::-webkit-scrollbar]:hidden {hold
			? 'cursor-grabbing'
			: 'cursor-grab'}"
		onscroll={(e) => {
			const at = near(Math.round(e.currentTarget.scrollLeft / STEP));
			if (at !== page) onmove(at);
		}}
		onpointerdown={(e) => {
			if (e.pointerType !== 'mouse' || e.button !== 0) return;
			hold = { x: e.clientX, left: e.currentTarget.scrollLeft };
			e.currentTarget.setPointerCapture(e.pointerId);
		}}
		onpointermove={(e) => {
			if (hold) e.currentTarget.scrollLeft = hold.left - (e.clientX - hold.x);
		}}
		onpointerup={() => {
			if (hold) onsettle?.();
			hold = null;
		}}
		onpointercancel={() => (hold = null)}
		onkeydown={(e) => {
			const to = keys[e.key];
			if (!to || e.metaKey || e.ctrlKey || e.altKey) return;
			e.preventDefault();
			onmove(near(to(page)));
		}}
	>
		<!-- Half the width on each side: the first and the last page reach the cursor -->
		<div class="box-content h-[70px] px-[50%]" style:width="{max * STEP}px">
			<div aria-hidden="true" class="relative h-full text-muted">
				<div
					class="absolute inset-x-0 bottom-5 h-5 bg-[repeating-linear-gradient(90deg,currentColor_0_1px,transparent_1px_30px)]"
				></div>
				<div
					class="absolute inset-x-0 bottom-5 h-[9px] bg-[repeating-linear-gradient(90deg,var(--color-line)_0_1px,transparent_1px_6px)]"
				></div>
				{#each starts as s, i (s.page)}
					<!-- Cut where the next one starts -->
					<span
						class="absolute top-0 bottom-[22px] truncate border-l-2 border-book pl-1.5 text-[13px] leading-5 font-semibold text-book"
						style:left="{s.page * STEP}px"
						style:max-width="{((starts[i + 1]?.page ?? max + 40) - s.page) * STEP - 4}px"
						>{s.label}</span
					>
				{/each}
				{#each Array.from({ length: Math.floor(max / 10) + 1 }, (_, i) => i * 10) as n (n)}
					<span
						class="absolute bottom-0 w-10 text-center text-xs leading-5 tabular-nums"
						style:left="{n * STEP - 20}px">{n}</span
					>
				{/each}
			</div>
		</div>
	</div>
	<span
		aria-hidden="true"
		class="pointer-events-none absolute top-[21px] bottom-4 left-1/2 -ml-0.5 w-1 rounded-full bg-accent shadow-[0_0_0_2px_var(--color-surface)]"
	></span>
</div>
