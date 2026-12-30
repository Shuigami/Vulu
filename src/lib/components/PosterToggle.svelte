<script lang="ts">
	import { haptic } from '#lib/haptics.ts';
	import type { MediaType } from '#lib/labels.ts';
	import Poster from './Poster.svelte';

	/** A poster tapped to choose the work, ticked while chosen (quick start, an empty list). */
	let {
		work,
		on,
		ontoggle
	}: {
		work: { title: string; type: MediaType; posterUrl: string | null };
		on: boolean;
		ontoggle: () => void;
	} = $props();
</script>

<button
	type="button"
	data-no-haptic
	aria-pressed={on}
	aria-label={work.title}
	title={work.title}
	class="relative block w-full cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
	onclick={() => {
		haptic('tap');
		ontoggle();
	}}
>
	<Poster src={work.posterUrl} title={work.title} type={work.type} class="w-full rounded-xl" />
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
