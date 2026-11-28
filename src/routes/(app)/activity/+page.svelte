<script lang="ts">
	import { resolve } from '$app/paths';
	import ActivityFeed from '#lib/components/ActivityFeed.svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.nav.activity} · Vulu</title></svelte:head>

<div class="flex flex-col gap-7">
	<div>
		<p class="eyebrow">{m.home.following}</p>
		<h1 class="sr-only">{m.nav.activity}</h1>
	</div>
	{#if data.items.length}
		<ActivityFeed items={data.items} scale={data.ratingScale} />
		{#if data.next}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
			<a
				href="{resolve('activity')}?before={encodeURIComponent(data.next)}"
				class="btn-ghost self-start">{m.activity.more}</a
			>
		{/if}
	{:else}
		<p class="text-muted">
			{m.activity.empty}
		</p>
	{/if}
</div>
