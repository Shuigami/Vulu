<script lang="ts">
	import type { MediaType } from '#lib/labels.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { type, label }: { type: MediaType; label?: string } = $props();
	const color: Record<MediaType, string> = {
		movie: 'text-movie',
		tv: 'text-tv',
		anime: 'text-anime',
		manga: 'text-manga',
		book: 'text-book'
	};
</script>

<span class="{color[type]} rounded-md bg-surface-2 px-2 py-0.5 text-xs font-semibold"
	>{label ?? m.type[type]}</span
>
