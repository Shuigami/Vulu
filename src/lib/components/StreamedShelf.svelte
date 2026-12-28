<script
	lang="ts"
	generics="T extends { provider: string; externalId: string; mediaId: number | null }"
>
	import { onMount, untrack, type ComponentProps } from 'svelte';
	import MediaShelf from '#lib/components/MediaShelf.svelte';
	import ShelfSkeleton from '#lib/components/ShelfSkeleton.svelte';
	import { growShelf, workKey } from '#lib/grow-shelf.ts';

	// A shelf filled as its lists arrive, so a slow provider only delays its own works: they slip in
	// after the cards already seen, which never move. Gone when every list came back empty.
	let {
		id,
		title,
		loading,
		parts,
		items
	}: {
		id: string;
		title: string;
		/** Read out while nothing has arrived. */
		loading: string;
		/** Best first; the first ones given are kept when the page data reloads. */
		parts: Promise<T[] | null>[];
		/** The cards of a list, some possibly left out. */
		items: (list: T[]) => ComponentProps<typeof MediaShelf>['items'];
	} = $props();

	let shown = $state.raw<T[]>([]);
	let waiting = $state(untrack(() => parts.length));
	let section = $state<HTMLElement>();
	const cards = $derived(items(shown));

	/** How many works of `shown` the visitor has had on screen, up to the row's right edge. */
	function seenCount() {
		const row = section?.querySelector('ul');
		if (!row || !cards.length || row.getBoundingClientRect().top > innerHeight) return 0;
		const { right } = row.getBoundingClientRect();
		const n = [...row.children].filter((li) => li.getBoundingClientRect().left < right).length;
		const last = cards[n - 1]?.key;
		return shown.findIndex((w) => workKey(w) === last) + 1;
	}

	onMount(() => {
		const lists: (T[] | null)[] = parts.map(() => null);
		let timer: ReturnType<typeof setTimeout> | undefined;
		// Lists arriving together (all cached) are placed at once, best first
		const place = () => {
			timer = undefined;
			shown = growShelf(shown, seenCount(), lists);
			waiting = lists.filter((l) => l === null).length;
		};
		let gone = false;
		parts.forEach(async (part, i) => {
			lists[i] = (await part.catch(() => null)) ?? [];
			if (!gone) timer ??= setTimeout(place, 100);
		});
		return () => {
			gone = true;
			clearTimeout(timer);
		};
	});
</script>

{#if cards.length || waiting}
	<section bind:this={section} aria-labelledby={id} class="flex flex-col gap-2.5 sm:gap-4">
		<h2 {id} class="h2">{title}</h2>
		{#if cards.length}
			<MediaShelf items={cards} label={title} />
		{:else}
			<ShelfSkeleton label={loading} noteLines={2} />
		{/if}
	</section>
{/if}
