<script lang="ts">
	// "Finished: rate it?" (#123): a small notice with the toasts, in the spirit of a check-in
	// notification. It blocks nothing and leaves on its own; "Rate it" opens the rating sheet.
	import { fly } from 'svelte/transition';
	import Poster from '#lib/components/Poster.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { openRating, rating } from '#lib/rating.svelte.ts';

	const m = $derived(i18n.m);
	const SHOWN_MS = 8000;

	const prompt = $derived(rating.prompt);
	const read = $derived(prompt?.type === 'manga' || prompt?.type === 'book');
	const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

	// Leaves after a while; a mouse resting on it keeps it (a finger never "rests": touch screens
	// may not send the leave event, which would keep it forever)
	let hovered = $state(false);
	$effect(() => {
		if (!prompt || hovered) return;
		const shown = prompt;
		const timer = setTimeout(() => {
			if (rating.prompt === shown) rating.prompt = null;
		}, SHOWN_MS);
		return () => clearTimeout(timer);
	});
</script>

{#if prompt}
	{#key prompt.mediaId}
		<div
			role="group"
			aria-label={m.rate.done(read)}
			transition:fly={{ y: 16, duration: reduced() ? 0 : 200 }}
			onpointerenter={(e) => e.pointerType === 'mouse' && (hovered = true)}
			onpointerleave={() => (hovered = false)}
			class="pointer-events-auto flex w-full max-w-md items-center gap-2 card rounded-2xl p-2 shadow-xl md:w-[26rem]"
		>
			<button
				type="button"
				class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl text-left"
				onclick={openRating}
			>
				<Poster
					src={prompt.posterUrl ?? null}
					title={prompt.title}
					type={prompt.type}
					class="w-9 rounded-md"
				/>
				<span class="flex min-w-0 flex-col">
					<span class="text-xs font-semibold text-success">{m.rate.done(read)}</span>
					<span class="truncate text-sm font-semibold text-ink">{prompt.title}</span>
				</span>
			</button>
			<button type="button" class="btn-accent min-h-9 shrink-0 px-3 text-sm" onclick={openRating}
				>★ {m.rate.cta}</button
			>
			<button
				type="button"
				class="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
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
