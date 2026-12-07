<script lang="ts">
	import { blankOnError } from '#lib/img.ts';
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let {
		list
	}: {
		list: {
			id: number;
			name: string;
			count: number;
			posters: string[];
			visibility: string;
			/** Popular lists (#83): whose list, and its likes */
			owner?: string;
			likes?: number;
		};
	} = $props();
</script>

<a
	href={resolve('/(app)/lists/[id]', { id: String(list.id) })}
	class="group flex flex-col gap-2.5 text-ink no-underline"
>
	<div
		class="grid aspect-[4/3] grid-cols-4 gap-0.5 overflow-hidden rounded-xl bg-surface-2 tile-frame"
	>
		{#each [0, 1, 2, 3] as i (i)}
			{#if list.posters[i]}
				<img
					src={list.posters[i]}
					alt=""
					loading="lazy"
					use:blankOnError
					class="h-full w-full object-cover"
				/>
			{:else}
				<span class="bg-surface-2"></span>
			{/if}
		{/each}
	</div>
	<div>
		<p class="leading-snug font-semibold group-hover:underline">{list.name}</p>
		<p class="mt-0.5 text-[13px] text-muted">
			{#if list.owner}{m.lists.by(list.owner)} ·
			{/if}{m.common.works(list.count)}{list.visibility === 'public'
				? ''
				: ` · ${m.common.private}`}{list.likes ? ` · ♥ ${list.likes}` : ''}
		</p>
	</div>
</a>
