<script lang="ts">
	import ActivityFeed from '#lib/components/ActivityFeed.svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();
	const item = $derived(data.items[0]);
</script>

<svelte:head><title>{item.name} · {item.title} · Vulu</title></svelte:head>

<div class="mx-auto flex max-w-2xl flex-col gap-4">
	<h1 class="sr-only">{m.nav.activity}</h1>
	<ActivityFeed items={data.items} scale={data.ratingScale} open />
</div>
