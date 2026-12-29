<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { SvelteMap } from 'svelte/reactivity';
	import Poster from '#lib/components/Poster.svelte';
	import type { MediaType } from '#lib/labels.ts';
	import { posterSeen } from '#lib/recall.ts';
	import { startBrowse } from '#lib/browse.svelte.ts';
	import { opening, startOpening } from '#lib/opening.svelte.ts';
	import { scrolltap } from '#lib/longpress.ts';
	import { edgefade } from '#lib/edgefade.ts';
	import { workmenu, type MenuWork } from '#lib/work-menu.svelte.ts';

	/** A work in the catalogue (`mediaId`) or a provider result, imported when opened. */
	type Item = {
		key: string;
		title: string;
		posterUrl: string | null;
		type: string;
		mediaId: number | null;
		provider?: string;
		externalId?: string;
		/** Small line under the title. */
		note?: string;
		/** Short label over the poster's corner (a release date). */
		badge?: string;
	};
	let {
		items,
		label,
		ranked = false
	}: {
		items: Item[];
		label: string;
		/** A chart: large outlined numbers beside the posters. */
		ranked?: boolean;
	} = $props();
	// Long press (#151): the status menu, adding a provider result imports it first
	const menuWork = (i: Item): MenuWork => ({
		mediaId: i.mediaId,
		type: i.type as MediaType,
		title: i.title,
		posterUrl: i.posterUrl,
		provider: i.provider,
		externalId: i.externalId
	});
	// Opening a work remembers the row: the media page swipes along it
	const browseFrom = (index: number) => startBrowse(items, index);
	const forms: HTMLFormElement[] = $state([]);
	// Room for the hover frame (2 px outline, 2 px offset): the padding keeps it unclipped and
	// scroll-padding keeps the snap from pushing the first poster against the edge
	const caption = 'flex flex-col gap-0.5 text-left text-[13px] leading-tight';

	// Posters load only once their card nears the visible part of the row, so the visible ones
	// are not slowed down by the rest. Each card gets its rank in the batch that came into view
	// together: posters fade in left to right, one after the other.
	const rank = new SvelteMap<string, number>();
	const keys = new WeakMap<Element, string>();
	let batch = 0;
	// One observer per row: entries come in the order cards were observed, the page order
	let io: IntersectionObserver | undefined;
	function nearby(node: HTMLElement, key: string) {
		io ??= new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					if (!e.isIntersecting) continue;
					io!.unobserve(e.target);
					if (!batch) setTimeout(() => (batch = 0), 150);
					rank.set(keys.get(e.target)!, batch++);
				}
			},
			{ root: node.parentElement, rootMargin: '0px 25%' }
		);
		keys.set(node, key);
		io.observe(node);
		return { destroy: () => io?.unobserve(node) };
	}
</script>

{#snippet poster(i: Item, index: number)}
	<div class="relative">
		{#if ranked}
			<!-- The poster covers the number's right edge -->
			<span
				aria-hidden="true"
				class="pointer-events-none absolute right-[calc(100%-0.75rem)] bottom-0 z-10 font-display text-[80px] leading-[0.74] font-extrabold tracking-tighter text-bg [-webkit-text-stroke:2px_var(--c-muted)] sm:text-[92px]"
				>{index + 1}</span
			>
		{/if}
		{@render image(i)}
		{#if i.badge}
			<span
				class="absolute top-1.5 left-1.5 rounded-md bg-bg/90 px-1.5 py-0.5 text-[11px] font-bold text-ink backdrop-blur"
				>{i.badge}</span
			>
		{/if}
	</div>
{/snippet}

{#snippet image(i: Item)}
	<!-- The shimmer stays under the poster until it has faded in; none for a poster already shown -->
	{@const seen = posterSeen(i.posterUrl)}
	<div class="relative rounded-[10px] {seen ? '' : 'shimmer'}">
		{#if seen || rank.has(i.key)}
			<Poster
				src={i.posterUrl}
				title={i.title}
				type={i.type as MediaType}
				delay={(rank.get(i.key) ?? 0) * 70}
				class="w-full rounded-[10px] tile-frame"
			/>
		{:else}
			<div class="aspect-[2/3] w-full"></div>
		{/if}
	</div>
{/snippet}

<ul
	class="-mx-2 -mt-2 flex snap-x scroll-px-2 [scrollbar-width:thin] gap-3.5 overflow-x-auto px-2 pt-2 pb-2"
	aria-label={label}
	use:scrolltap
	use:edgefade
>
	{#each items as i, index (i.key)}
		<li
			class="shrink-0 snap-start {ranked
				? index < 9
					? 'w-[162px] pl-11 sm:w-[184px] sm:pl-13'
					: 'w-[200px] pl-20 sm:w-[228px] sm:pl-24'
				: 'w-[118px] sm:w-[132px]'}"
			use:nearby={i.key}
		>
			{#if i.mediaId !== null}
				<a
					href={resolve('/(app)/media/[id]', { id: String(i.mediaId) })}
					class="group flex flex-col gap-2 text-ink no-underline"
					onclick={() => browseFrom(index)}
					use:workmenu={{ work: menuWork(i) }}
				>
					{@render poster(i, index)}
					<span class={caption}>
						<span class="line-clamp-2 font-semibold group-hover:underline">{i.title}</span>
						{#if i.note}<span class="line-clamp-2 text-muted">{i.note}</span>{/if}
					</span>
				</a>
			{:else}
				<!-- A link, not a button: a row of <button>s does not scroll on iOS Safari. Without
				     JavaScript it searches the title; with it, the form imports the work and opens it -->
				<form
					method="post"
					action="{resolve('search')}?/open"
					bind:this={forms[index]}
					use:enhance={() => {
						browseFrom(index);
						const stillHere = startOpening();
						return async ({ update }) => {
							// Gone elsewhere meanwhile: the work stays imported, the page stays (#148)
							if (!stillHere()) return;
							await update();
							opening.active = false;
						};
					}}
				>
					<input type="hidden" name="type" value={i.type} />
					<input type="hidden" name="provider" value={i.provider} />
					<input type="hidden" name="externalId" value={i.externalId} />
					<a
						href="{resolve('search')}?q={encodeURIComponent(i.title)}"
						class="group flex flex-col gap-2 text-ink no-underline"
						onclick={(e) => {
							e.preventDefault();
							forms[index]?.requestSubmit();
						}}
						use:workmenu={{ work: menuWork(i) }}
					>
						{@render poster(i, index)}
						<span class={caption}>
							<span class="line-clamp-2 font-semibold group-hover:underline">{i.title}</span>
							{#if i.note}<span class="line-clamp-2 text-muted">{i.note}</span>{/if}
						</span>
					</a>
				</form>
			{/if}
		</li>
	{/each}
</ul>
