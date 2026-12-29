<script
	lang="ts"
	generics="T extends { provider: string; externalId: string; mediaId: number | null }"
>
	import { onMount, untrack, type ComponentProps } from 'svelte';
	import MediaShelf from '#lib/components/MediaShelf.svelte';
	import ShelfSkeleton from '#lib/components/ShelfSkeleton.svelte';
	import { growShelf, workKey } from '#lib/grow-shelf.ts';
	import { recall, remember } from '#lib/recall.ts';

	// A shelf filled as its lists arrive, so a slow provider only delays its own works: they slip in
	// after the cards already seen, which never move. Gone when every list came back empty. Back on
	// the page, the last shelf shows at once and is brought up to date once every list is there.
	let {
		id,
		memory,
		title,
		loading,
		parts,
		items
	}: {
		id: string;
		/** Where the shelf is remembered (who is looking, in which language). */
		memory: string;
		title: string;
		/** Read out while nothing has arrived. */
		loading: string;
		/** Best first; the first ones given are kept when the page data reloads. */
		parts: Promise<T[] | null>[];
		/** The cards of a list, some possibly left out. */
		items: (list: T[]) => ComponentProps<typeof MediaShelf>['items'];
	} = $props();

	const key = untrack(() => `${memory}:${id}`);
	const last = recall<T[]>(key);
	let shown = $state.raw<T[]>(last ?? []);
	let waiting = $state(untrack(() => (last ? 0 : parts.length)));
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
			const left = lists.filter((l) => l === null).length;
			if (last) {
				if (left || failed) return;
				// Works that left the lists meanwhile (added to the library) leave the shelf
				const now = new Set(lists.flatMap((l) => l ?? []).map(workKey));
				const seen = shown.slice(0, seenCount()).filter((w) => now.has(workKey(w)));
				shown = growShelf(seen, seen.length, lists);
			} else shown = growShelf(shown, seenCount(), lists);
			waiting = left;
			if (!left) remember(key, shown);
		};
		let gone = false;
		// A list that could not be read: a remembered shelf stays as it is
		let failed = false;
		parts.forEach(async (part, i) => {
			const list = await part.catch(() => null);
			failed ||= list === null;
			lists[i] = list ?? [];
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
