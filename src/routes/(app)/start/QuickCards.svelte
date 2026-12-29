<script lang="ts">
	import { untrack } from 'svelte';
	import { deserialize } from '$app/forms';
	import { resolve } from '$app/paths';
	import Poster from '#lib/components/Poster.svelte';
	import StarRating from '#lib/components/StarRating.svelte';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import { haptic } from '#lib/haptics.ts';
	import { postAction, toastError } from '#lib/toast.svelte.ts';
	import { isMediaType } from '#lib/labels.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { QuickCard } from '#lib/server/quickstart.ts';
	import { bottombar } from '#lib/bottombar.ts';

	const m = $derived(i18n.m);

	let { data }: { data: { cards: QuickCard[]; more: Promise<QuickCard[]> } } = $props();

	// Quick start (#130): one work at a time; right "seen", left "not for me", up "want to",
	// down "in progress" (nothing to be in the middle of in a movie)
	type Choice = 'seen' | 'want' | 'current' | 'skip';
	const FLING = { seen: 'right', want: 'up', current: 'down', skip: 'left' } as const;
	// The first cards, then the streamed ones: the queue grows on its own once the page is open
	let queue = $state<QuickCard[]>(untrack(() => [...data.cards]));
	let index = $state(0);
	let added = $state(0);
	let loadingMore = $state(true);
	$effect(() => {
		data.more.then((more) => {
			const taken = new Set(queue.map((c) => c.key));
			queue.push(...more.filter((c) => !taken.has(c.key)));
			loadingMore = false;
		});
	});
	const card = $derived(queue[index]);
	const read = (c: QuickCard) => c.type === 'manga' || c.type === 'book';
	// The last work marked seen, rated from the row under the next card
	let rating = $state<{ mediaId: number; title: string; halves: number } | null>(null);

	async function post(action: string, fields: Record<string, string | number>) {
		const result = deserialize(await (await postAction(action, fields)).text());
		if (result.type !== 'success') throw new Error(action);
		return result.data as { mediaId?: number; added?: boolean } | undefined;
	}

	async function choose(choice: Choice) {
		const c = card;
		// One card at a time: a choice made while the last one flies away would land on it again
		if (!c || fling || (choice === 'current' && c.type === 'movie')) return;
		fling = FLING[choice];
		haptic(choice === 'skip' ? 'tap' : 'success');
		// The next card shows at once; the save runs behind it
		setTimeout(
			() => {
				index++;
				fling = null;
				dx = dy = 0;
			},
			reduced() ? 0 : 180
		);
		if (rating && choice !== 'seen') rating = null;
		try {
			const res = await post('?/mark', {
				choice,
				mediaId: c.mediaId ?? '',
				type: c.type,
				provider: c.provider ?? '',
				externalId: c.externalId ?? ''
			});
			if (res?.added) added++;
			if (choice === 'seen' && res?.mediaId)
				rating = { mediaId: res.mediaId, title: c.title, halves: 0 };
		} catch {
			toastError(m.quickStart.failed);
		}
	}

	async function rate(halves: number) {
		if (!rating) return;
		rating.halves = halves;
		try {
			await post('?/rate', { mediaId: rating.mediaId, halves });
			haptic('success');
		} catch {
			toastError(m.quickStart.failed);
		}
	}

	// Dragging the card: past THRESHOLD it is thrown in that direction
	const THRESHOLD = 90;
	let dx = $state(0);
	let dy = $state(0);
	let dragging = $state(false);
	let fling = $state<(typeof FLING)[Choice] | null>(null);
	let start: { x: number; y: number; id: number } | null = null;
	const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

	function down(e: PointerEvent) {
		if ((e.target as Element).closest('button, a')) return;
		start = { x: e.clientX, y: e.clientY, id: e.pointerId };
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragging = true;
	}
	function move(e: PointerEvent) {
		if (!start || e.pointerId !== start.id) return;
		dx = e.clientX - start.x;
		dy = e.clientY - start.y;
		if (card?.type === 'movie') dy = Math.min(0, dy);
	}
	function up(e: PointerEvent) {
		if (!start || e.pointerId !== start.id) return;
		start = null;
		dragging = false;
		if (dx > THRESHOLD) choose('seen');
		else if (dx < -THRESHOLD) choose('skip');
		else if (dy < -THRESHOLD) choose('want');
		else if (dy > THRESHOLD) choose('current');
		else dx = dy = 0;
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
		const choice = {
			ArrowRight: 'seen',
			ArrowLeft: 'skip',
			ArrowUp: 'want',
			ArrowDown: 'current'
		}[e.key] as Choice | undefined;
		if (!choice) return;
		e.preventDefault();
		choose(choice);
	}
	const transform = $derived(
		fling === 'right'
			? 'translateX(120vw) rotate(20deg)'
			: fling === 'left'
				? 'translateX(-120vw) rotate(-20deg)'
				: fling === 'up'
					? 'translateY(-110vh)'
					: fling === 'down'
						? 'translateY(110vh)'
						: `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`
	);
	// Which choice the drag points to, shown as a stamp on the card
	const hint = $derived<Choice | null>(
		dx > THRESHOLD / 2
			? 'seen'
			: dx < -THRESHOLD / 2
				? 'skip'
				: dy < -THRESHOLD / 2
					? 'want'
					: dy > THRESHOLD / 2
						? 'current'
						: null
	);
</script>

<svelte:window {onkeydown} />

<div class="mx-auto flex max-w-md flex-col gap-5">
	<header class="flex flex-col gap-1.5">
		<div class="flex items-center justify-between gap-3">
			<h1 class="font-display text-2xl font-extrabold">{m.quickStart.title}</h1>
			<span class="text-sm font-semibold text-accent-ink tabular-nums" aria-live="polite"
				>{m.quickStart.added(added)}</span
			>
		</div>
		<p class="text-sm text-muted">{m.quickStart.intro}</p>
	</header>

	{#if card}
		{@const seenLabel = read(card) ? m.quickStart.read : m.quickStart.seen}
		<div class="relative">
			{#key card.key}
				<article
					aria-label={card.title}
					class="relative flex touch-none flex-col gap-3 card p-3 select-none {dragging
						? ''
						: 'motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out'}"
					style:transform
					onpointerdown={down}
					onpointermove={move}
					onpointerup={up}
					onpointercancel={up}
				>
					<Poster
						src={card.posterUrl}
						title={card.title}
						type={isMediaType(card.type) ? card.type : 'movie'}
						class="pointer-events-none mx-auto w-[min(100%,max(8rem,calc((100dvh-34rem)*2/3)))] rounded-xl"
					/>
					{#if hint}
						<span
							aria-hidden="true"
							class="absolute top-8 left-1/2 -translate-x-1/2 -rotate-6 rounded-xl border-4 px-4 py-1 font-display text-2xl font-extrabold uppercase {hint ===
							'seen'
								? 'border-success text-success'
								: hint === 'want' || hint === 'current'
									? 'border-accent text-accent-ink'
									: 'border-danger text-danger'} bg-surface/80"
							>{hint === 'seen'
								? seenLabel
								: hint === 'want'
									? m.quickStart.want
									: hint === 'current'
										? m.quickStart.current
										: m.quickStart.notSeen}</span
						>
					{/if}
					<div class="flex flex-col gap-1 px-1 pb-1">
						<div class="flex items-center gap-2">
							{#if isMediaType(card.type)}<TypeTag type={card.type} />{/if}
							{#if card.year}<span class="text-[13px] text-muted">{card.year}</span>{/if}
						</div>
						<h2 class="font-display text-xl leading-tight font-bold">{card.title}</h2>
					</div>
				</article>
			{/key}
		</div>

		<!-- Phones: always in sight at the bottom, where the tab bar is on the other pages -->
		<div
			use:bottombar
			class="flex flex-col gap-2 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-line max-md:bg-surface/95 max-md:px-4 max-md:pt-3 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-md:backdrop-blur"
		>
			{@render ratingRow()}
			<div class="grid gap-2 {card.type === 'movie' ? 'grid-cols-3' : 'grid-cols-2'}">
				<button type="button" class="btn-ghost min-h-12" onclick={() => choose('skip')}
					>{m.quickStart.notSeen}</button
				>
				<button type="button" class="btn-ghost min-h-12" onclick={() => choose('want')}
					>{m.quickStart.want}</button
				>
				{#if card.type !== 'movie'}
					<button type="button" class="btn-ghost min-h-12" onclick={() => choose('current')}
						>{m.quickStart.current}</button
					>
				{/if}
				<button type="button" class="btn-accent min-h-12" onclick={() => choose('seen')}
					>{seenLabel}</button
				>
			</div>
		</div>
		<p class="text-center text-xs text-muted max-md:hidden">{m.quickStart.keys}</p>
	{:else if loadingMore}
		<p class="card p-6 text-center text-muted max-sm:p-4" aria-busy="true">
			{m.quickStart.loading}
		</p>
	{:else}
		<div class="flex flex-col gap-1 card p-4 sm:p-6">
			<p class="font-display text-lg font-bold">{m.quickStart.end}</p>
			<p class="text-sm text-muted">{m.quickStart.endText}</p>
		</div>
	{/if}

	{#if !card}{@render ratingRow()}{/if}

	{#snippet ratingRow()}
		{#if rating}
			<div class="flex items-center justify-between gap-3 card px-4 py-2.5" data-no-swipe>
				<span class="min-w-0 truncate text-sm font-semibold">{m.quickStart.rate(rating.title)}</span
				>
				<StarRating rated={rating.halves} onrate={rate} size={24} />
			</div>
		{/if}
	{/snippet}

	<div class="flex items-center justify-between gap-3 text-sm">
		<a href={resolve('import')}>{m.quickStart.importInstead}</a>
		<a href={resolve('library')} class="btn-ink">{m.quickStart.done}</a>
	</div>
</div>
