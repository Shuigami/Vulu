<script lang="ts">
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { MEDIA_TYPES } from '#lib/labels.ts';
	import QuickCards from './QuickCards.svelte';
	import type { PageProps } from './$types';

	const m = $derived(i18n.m);
	let { data }: PageProps = $props();

	const dot = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	} as const;
</script>

<svelte:head><title>{m.quickStart.title} · Vulu</title></svelte:head>

{#if data.types}
	{#key data.types.join()}
		<QuickCards {data} />
	{/key}
{:else}
	<!-- What the member follows, before any card: a plain GET form, works without JavaScript -->
	<form method="get" class="mx-auto flex max-w-md flex-col gap-5">
		<div class="flex flex-col gap-1.5">
			<h1 class="font-display text-2xl font-extrabold">{m.quickStart.pick}</h1>
			<p class="text-sm text-muted">{m.quickStart.pickText}</p>
		</div>
		<input type="hidden" name="go" value="1" />
		<fieldset class="flex flex-col gap-2">
			<legend class="sr-only">{m.quickStart.pick}</legend>
			{#each MEDIA_TYPES as t (t)}
				<label
					class="flex min-h-14 cursor-pointer items-center gap-3 card px-4 font-semibold has-checked:border-accent has-checked:bg-accent/15 has-focus-visible:outline-2 has-focus-visible:outline-accent"
				>
					<span class="size-2.5 rounded-full {dot[t]}" aria-hidden="true"></span>
					<span class="flex-1">{m.typePlural[t]}</span>
					<input type="checkbox" name="types" value={t} class="size-5 accent-accent" />
				</label>
			{/each}
		</fieldset>
		<div class="flex items-center justify-between gap-3 text-sm">
			<a href={resolve('import')}>{m.quickStart.importInstead}</a>
			<button class="btn-accent px-6">{m.quickStart.go}</button>
		</div>
	</form>
{/if}
