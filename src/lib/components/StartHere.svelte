<script lang="ts">
	import { resolve } from '$app/paths';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { openSearch } from '#lib/search-ui.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	/** Empty library or nothing in progress: points to the ways of filling it (#131). */
	let { title }: { title: string } = $props();
</script>

<EmptyState kind="library" {title} text={m.startHere.text}>
	<button type="button" class="btn-accent" onclick={openSearch}>{m.startHere.search}</button>
	<a href={resolve('start')} class="btn-ghost">{m.startHere.quickStart}</a>
	<a href={resolve('import')} class="btn-ghost">{m.startHere.importFrom}</a>
	<a href="{resolve('/(app)')}#trending" class="btn-ghost">{m.startHere.trending}</a>
</EmptyState>
