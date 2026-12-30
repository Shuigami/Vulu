<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SvelteMap } from 'svelte/reactivity';
	import { bottombar } from '#lib/bottombar.ts';
	import Poster from '#lib/components/Poster.svelte';
	import { edgefade } from '#lib/edgefade.ts';
	import { haptic } from '#lib/haptics.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { MediaType } from '#lib/labels.ts';
	import type { QuickCard } from '#lib/server/quickstart.ts';

	let {
		types,
		classics,
		picked,
		header,
		ontoggle,
		onnext
	}: {
		types: MediaType[];
		/** By type; missing while its provider answers. */
		classics: Partial<Record<MediaType, QuickCard[]>>;
		picked: SvelteMap<string, unknown>;
		header: Snippet<[string]>;
		ontoggle: (card: QuickCard) => void;
		onnext: () => void;
	} = $props();
	const m = $derived(i18n.m);

	/** Works shown at first, and added by each "More". */
	const PAGE = 12;
	let chosen = $state<MediaType | null>(null);
	// The first type with something to tap; one still waited for keeps its place
	const type = $derived(chosen ?? types.find((t) => classics[t]?.length !== 0) ?? types[0]);
	let pages = $state<Partial<Record<MediaType, number>>>({});
	const list = $derived(classics[type]);
	const shown = $derived(list?.slice(0, PAGE * (pages[type] ?? 1)));
	const read = (t: MediaType) => t === 'manga' || t === 'book';
</script>

<div class="mx-auto flex max-w-3xl flex-col gap-4">
	{@render header(
		m.quickStart.tap(types.every(read) ? 'read' : types.some(read) ? 'both' : 'seen')
	)}
	{#if types.length > 1}
		<div class="scroll-row" role="group" aria-label={m.library.byType} use:edgefade>
			<!-- A type with nothing to tap goes away -->
			{#each types.filter((t) => classics[t]?.length !== 0) as t (t)}
				<button
					type="button"
					class={t === type ? 'chip-on' : 'chip'}
					aria-pressed={t === type}
					onclick={() => (chosen = t)}>{m.typePlural[t]}</button
				>
			{/each}
		</div>
	{/if}

	<ul class="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-6" aria-busy={!shown}>
		{#each shown ?? [] as c (c.key)}
			{@const on = picked.has(c.key)}
			<li>
				<button
					type="button"
					data-no-haptic
					aria-pressed={on}
					aria-label={c.title}
					title={c.title}
					class="relative block w-full cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
					onclick={() => {
						haptic('tap');
						ontoggle(c);
					}}
				>
					<Poster src={c.posterUrl} title={c.title} {type} class="w-full rounded-xl" />
					{#if on}
						<span
							aria-hidden="true"
							class="absolute inset-0 flex items-center justify-center rounded-xl bg-black/55 ring-3 ring-accent"
							><svg
								class="text-accent"
								width="44"
								height="44"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.6"
								stroke-linecap="round"
								stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
							></span
						>
					{/if}
				</button>
			</li>
		{:else}
			{#if !list}
				{#each { length: PAGE }, i (i)}
					<li class="aspect-2/3 animate-pulse rounded-xl bg-surface-2"></li>
				{/each}
			{/if}
		{/each}
	</ul>
	{#if !list}
		<p class="sr-only" aria-live="polite">{m.quickStart.loading}</p>
	{:else if shown!.length === list.length}
		<p class="text-sm text-muted">{m.quickStart.allShown(m.typePlural[type])}</p>
	{/if}

	<div
		use:bottombar
		class="sticky bottom-0 z-30 grid gap-2 border-t border-line bg-surface/95 py-3 backdrop-blur max-md:fixed max-md:inset-x-0 max-md:px-4 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-4 {list &&
		shown!.length < list.length
			? 'grid-cols-2'
			: ''}"
	>
		{#if list && shown!.length < list.length}
			<button
				type="button"
				class="btn-ghost min-h-12"
				onclick={() => (pages[type] = (pages[type] ?? 1) + 1)}
				>{m.quickStart.moreOf(m.typePlural[type])}</button
			>
		{/if}
		<button
			type="button"
			class="{picked.size ? 'btn-accent' : 'btn-ghost'} min-h-12"
			onclick={onnext}
			>{picked.size ? m.quickStart.rateMine(picked.size) : m.quickStart.skipStep}</button
		>
	</div>
</div>
