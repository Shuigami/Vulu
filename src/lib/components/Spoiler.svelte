<script lang="ts">
	import type { Snippet } from 'svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	/**
	 * Spoiler protection (#125): blurs its content while `hidden`. With `onreveal`, a button over
	 * it shows it again (the episode page); without, it stays blurred (lists open the episode).
	 */
	let {
		hidden,
		onreveal,
		class: className = '',
		children
	}: { hidden: boolean; onreveal?: () => void; class?: string; children: Snippet } = $props();
</script>

{#if hidden}
	<div class="relative overflow-hidden {onreveal ? 'min-h-14' : ''} {className}">
		<div class="pointer-events-none blur-md select-none" aria-hidden="true" inert>
			{@render children()}
		</div>
		{#if onreveal}
			<button
				type="button"
				class="absolute inset-0 z-10 grid cursor-pointer place-items-center p-2 text-[13px] font-semibold text-ink"
				onclick={onreveal}
				><span class="rounded-full bg-surface/85 px-3 py-1.5 shadow-sm">{m.media.spoiler}</span
				></button
			>
		{/if}
	</div>
{:else}
	<div class={className}>{@render children()}</div>
{/if}
