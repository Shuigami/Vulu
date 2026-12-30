<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { MediaType } from '#lib/labels.ts';
	import type { QuickCard } from '#lib/server/quickstart.ts';
	import QuickCards from './QuickCards.svelte';
	import QuickGrid from './QuickGrid.svelte';
	import { QuickSaves } from './quick-saves.svelte.ts';

	// Quick start (#130), in three steps: tap the classics already seen, rate them, then popular
	// and trending works one at a time. Every tap is saved as it is made.
	let {
		data
	}: {
		data: {
			types: MediaType[];
			classics: { type: MediaType; cards: Promise<QuickCard[]> }[];
			cards: QuickCard[];
			more: Promise<QuickCard[]>;
		};
	} = $props();
	const m = $derived(i18n.m);

	const saves = new QuickSaves();
	let step = $state<'grid' | 'rate' | 'cards'>('grid');
	const steps = ['grid', 'rate', 'cards'] as const;

	// The classics of each type, as their provider answers; null while waiting
	let classics = $state<Partial<Record<MediaType, QuickCard[]>>>({});
	untrack(() => {
		for (const { type, cards } of data.classics)
			cards.then((list) => {
				classics[type] = list;
				// Nothing to tap (no provider, or a library that has them all): straight to the cards
				if (step === 'grid' && data.types.every((t) => classics[t]?.length === 0)) step = 'cards';
			});
	});
	/** The works tapped, in order, with their rating in half stars. */
	const picked = new SvelteMap<string, { card: QuickCard; halves: number }>();
	async function toggle(card: QuickCard) {
		if (picked.delete(card.key)) return void saves.undo(card, 'seen');
		picked.set(card.key, { card, halves: 0 });
		if (!(await saves.mark(card, 'seen'))) picked.delete(card.key);
	}

	/** Shown in the grid already: not offered again one at a time. */
	const offered = $derived(new Set(Object.values(classics).flatMap((l) => l.map((c) => c.key))));

	let leaving = $state(false);
	async function finish(e: MouseEvent) {
		if (e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		leaving = true;
		// The library must show what was just tapped
		await saves.settled(5000);
		await goto(resolve('library'));
	}
</script>

{#snippet header(title: string, back?: { label: string; act: () => void })}
	<header class="flex flex-col gap-1.5 max-sm:-mt-5">
		<div class="flex min-h-10 items-center gap-3 text-sm">
			{#if back}
				<button type="button" class="btn-ghost min-h-10 px-3 text-sm" onclick={back.act}>
					<svg
						aria-hidden="true"
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.2"
						stroke-linecap="round"
						stroke-linejoin="round"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"></path></svg
					>
					{back.label}
				</button>
			{:else}
				<span class="text-muted tabular-nums"
					>{m.quickStart.step(steps.indexOf(step) + 1, steps.length)}</span
				>
			{/if}
			<span class="ml-auto font-semibold text-accent-ink tabular-nums" aria-live="polite"
				>{m.quickStart.added(saves.added)}</span
			>
			<a
				href={resolve('library')}
				class="btn-ghost min-h-10 px-3 text-sm {leaving ? 'animate-pulse' : ''}"
				aria-busy={leaving}
				onclick={finish}>{m.quickStart.done}</a
			>
		</div>
		<h1 class="font-display text-2xl font-extrabold">{title}</h1>
	</header>
{/snippet}

{#if step === 'grid'}
	<QuickGrid
		types={data.types}
		{classics}
		{picked}
		{header}
		ontoggle={toggle}
		onnext={() => (step = picked.size ? 'rate' : 'cards')}
	/>
{:else}
	{#key step}
		<QuickCards
			{saves}
			{header}
			rate={step === 'rate' ? [...picked.values()] : null}
			cards={data.cards.filter((c) => !offered.has(c.key))}
			more={data.more.then((list) => list.filter((c) => !offered.has(c.key)))}
			onrated={(card, halves) => (picked.get(card.key)!.halves = halves)}
			onback={() => (step = 'grid')}
			onnext={() => (step = 'cards')}
		/>
	{/key}
{/if}
