<script lang="ts">
	// The media page's sections, on one line that stays at the top of the screen while scrolling.
	// Plain anchors before hydration; then the page scrolls without filling the history.
	import { tick } from 'svelte';
	import { edgefade } from '#lib/edgefade.ts';

	let { items, label }: { items: { id: string; label: string }[]; label: string } = $props();

	let nav = $state<HTMLElement>();
	let current = $state<string | null>(null);

	/** The line under the current section, sliding from one to the next. */
	let mark = $state<{ left: number; width: number } | null>(null);
	const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	function place(slide = true) {
		const on = nav?.querySelector<HTMLElement>('[aria-current]');
		mark = on ? { left: on.offsetLeft, width: on.offsetWidth } : null;
		// The row alone moves sideways, never the page
		if (nav && on)
			nav.scrollTo({
				left: on.offsetLeft - nav.clientWidth / 2 + on.offsetWidth / 2,
				behavior: slide && !reduced() ? 'smooth' : 'instant'
			});
	}

	// After a tap the line goes straight to that section, without stopping at those passed by
	let heading = false;
	let arrived: ReturnType<typeof setTimeout> | undefined;
	function onscroll() {
		if (!heading) return follow();
		clearTimeout(arrived);
		arrived = setTimeout(() => (heading = false), 150);
	}
	let frame = 0;
	function follow() {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			if (!nav) return;
			// The last section whose start went past the bar; at the very bottom, the last one
			const line = nav.getBoundingClientRect().bottom + 48;
			const bottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
			const passed = items.filter((i) => {
				const at = document.getElementById(i.id)?.getBoundingClientRect().top;
				return at !== undefined && (at <= line || (bottom && at < innerHeight));
			});
			const next = passed.at(-1)?.id ?? null;
			if (next === current) return;
			current = next;
			void tick().then(() => place());
		});
	}
	$effect(() => {
		void items;
		follow();
		// The labels' widths change with the font, the screen and the language
		const resize = new ResizeObserver(() => place(false));
		for (const a of nav?.children ?? []) resize.observe(a);
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(arrived);
			resize.disconnect();
		};
	});

	function go(e: MouseEvent, id: string) {
		const target = document.getElementById(id);
		if (!target || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		current = id;
		heading = true;
		// Nothing to scroll (there already): no scroll event ends it
		clearTimeout(arrived);
		arrived = setTimeout(() => (heading = false), 150);
		void tick().then(() => place());
		target.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
		// Keyboard and screen readers go on from the section
		target.tabIndex = -1;
		target.focus({ preventScroll: true });
	}
</script>

<svelte:window {onscroll} onresize={follow} />

<div
	class="sticky top-0 z-20 -my-4 border-b border-line bg-bg/92 pt-[env(safe-area-inset-top)] backdrop-blur max-sm:-mx-4 sm:-mx-6"
>
	<nav
		bind:this={nav}
		aria-label={label}
		class="relative flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 sm:px-6"
		use:edgefade
	>
		{#each items as i (i.id)}
			<a
				href="#{i.id}"
				data-sveltekit-reload
				aria-current={current === i.id ? 'true' : undefined}
				class="flex min-h-11 shrink-0 items-center px-3 text-sm font-medium whitespace-nowrap no-underline transition-colors duration-250 motion-reduce:transition-none {current ===
				i.id
					? 'text-ink'
					: 'text-muted hover:text-ink'}"
				onclick={(e) => go(e, i.id)}>{i.label}</a
			>
		{/each}
		{#if mark}<span
				aria-hidden="true"
				class="absolute bottom-0 left-0 h-0.5 rounded-full bg-accent transition-[translate,width] duration-250 ease-out motion-reduce:transition-none"
				style:width="{mark.width}px"
				style:translate="{mark.left}px 0"
			></span>{/if}
	</nav>
</div>
