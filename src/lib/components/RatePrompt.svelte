<script lang="ts">
	// "Finished: rate it?" (#123): a small notice at the top, in the spirit of a check-in
	// notification. It blocks nothing and leaves on its own; a tap opens the rating sheet.
	import { fly } from 'svelte/transition';
	import Poster from '#lib/components/Poster.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { openRating, rating } from '#lib/rating.svelte.ts';

	const m = $derived(i18n.m);
	const SHOWN_MS = 9000;

	const prompt = $derived(rating.prompt);
	const read = $derived(prompt?.type === 'manga' || prompt?.type === 'book');
	const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

	// Leaves after a while, unless a finger or the mouse is on it
	let held = $state(false);
	$effect(() => {
		if (!prompt || held) return;
		const shown = prompt;
		const timer = setTimeout(() => {
			if (rating.prompt === shown) rating.prompt = null;
		}, SHOWN_MS);
		return () => clearTimeout(timer);
	});
</script>

<!-- Under the header on phones, top right on wider screens; above the page, below dialogs -->
<div
	class="pointer-events-none fixed inset-x-3 top-[calc(4.25rem+env(safe-area-inset-top))] z-40 flex justify-center md:inset-x-auto md:top-20 md:right-6"
>
	{#if prompt}
		{#key prompt.mediaId}
			<div
				role="status"
				transition:fly={{ y: -16, duration: reduced() ? 0 : 220 }}
				onpointerenter={() => (held = true)}
				onpointerleave={() => (held = false)}
				class="pointer-events-auto relative flex w-full max-w-md items-center gap-3 card rounded-2xl py-2 pr-2 pl-2 shadow-xl"
			>
				<Poster
					src={prompt.posterUrl ?? null}
					title={prompt.title}
					type={prompt.type}
					class="w-9 rounded-md"
				/>
				<button
					type="button"
					class="flex min-w-0 flex-1 cursor-pointer flex-col items-start text-left after:absolute after:inset-0 after:rounded-2xl"
					onclick={openRating}
				>
					<span class="text-xs font-semibold text-success">{m.rate.done(read)}</span>
					<span class="w-full truncate text-sm font-semibold text-ink">{prompt.title}</span>
				</button>
				<span
					class="pointer-events-none btn-accent min-h-9 shrink-0 px-3 text-sm"
					aria-hidden="true">★ {m.rate.cta}</span
				>
				<button
					type="button"
					class="relative z-10 grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
					aria-label={m.rate.dismiss}
					onclick={() => (rating.prompt = null)}
					><svg
						aria-hidden="true"
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2.4"
						stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg
					></button
				>
			</div>
		{/key}
	{/if}
</div>
