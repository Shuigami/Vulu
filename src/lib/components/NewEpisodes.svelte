<script lang="ts">
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	/**
	 * Episodes out past the progress (#124); nothing is shown at 0, unless the next season is
	 * announced: then the work is up to date, not paused (#152).
	 */
	let {
		count,
		next = null,
		class: className = ''
	}: {
		count: number;
		next?: { number: number; date: string | null } | null;
		class?: string;
	} = $props();
</script>

{#if count > 0}
	<span
		class="rounded-md bg-accent px-1.5 py-0.5 text-xs font-bold whitespace-nowrap text-on-accent {className}"
		title={m.home.newEpisodesLabel(count)}
		><span aria-hidden="true">{m.home.newEpisodes(count)}</span><span class="sr-only"
			>{m.home.newEpisodesLabel(count)}</span
		></span
	>
{:else if next}
	<span
		class="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-muted {className}"
		title={m.home.nextSeason(next.number, next.date)}
		>{m.home.upToDate}<span class="sr-only">, {m.home.nextSeason(next.number, next.date)}</span
		></span
	>
{/if}
