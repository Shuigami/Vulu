<script lang="ts">
	// The media page's sections, on one line that stays at the top of the screen while scrolling.
	// Plain anchors before hydration; then the page scrolls without filling the history.
	import { tick } from 'svelte';
	import { edgefade } from '#lib/edgefade.ts';

	let { items, label }: { items: { id: string; label: string }[]; label: string } = $props();

	let nav = $state<HTMLElement>();
	let current = $state<string | null>(null);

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
			void tick().then(() => {
				// The row alone moves sideways, never the page
				const on = nav?.querySelector<HTMLElement>('[aria-current]');
				if (nav && on)
					nav.scrollTo({ left: on.offsetLeft - nav.clientWidth / 2 + on.offsetWidth / 2 });
			});
		});
	}
	$effect(() => {
		void items;
		follow();
		return () => cancelAnimationFrame(frame);
	});

	function go(e: MouseEvent, id: string) {
		const target = document.getElementById(id);
		if (!target || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
		target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
		// Keyboard and screen readers go on from the section
		target.tabIndex = -1;
		target.focus({ preventScroll: true });
	}
</script>

<svelte:window onscroll={follow} onresize={follow} />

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
				class="flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm whitespace-nowrap no-underline {current ===
				i.id
					? 'border-accent font-semibold text-ink'
					: 'border-transparent text-muted hover:text-ink'}"
				onclick={(e) => go(e, i.id)}>{i.label}</a
			>
		{/each}
	</nav>
</div>
