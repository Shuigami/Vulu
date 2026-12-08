<script lang="ts">
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	/** Episodes out past the progress (#124); nothing is shown at 0. */
	let { count, class: className = '' }: { count: number; class?: string } = $props();
</script>

{#if count > 0}
	<span
		class="rounded-md bg-accent px-1.5 py-0.5 text-xs font-bold whitespace-nowrap text-on-accent {className}"
		title={m.home.newEpisodesLabel(count)}
		><span aria-hidden="true">{m.home.newEpisodes(count)}</span><span class="sr-only"
			>{m.home.newEpisodesLabel(count)}</span
		></span
	>
{/if}
