<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { fade } from 'svelte/transition';
	import { resolve } from '$app/paths';
	import Poster from '#lib/components/Poster.svelte';
	import StarRating from '#lib/components/StarRating.svelte';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import { haptic } from '#lib/haptics.ts';
	import { motion } from '#lib/motion.ts';
	import { isMediaType } from '#lib/labels.ts';
	import { statusName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { QuickCard } from '#lib/server/quickstart.ts';
	import { bottombar } from '#lib/bottombar.ts';
	import type { Choice, QuickSaves } from './quick-saves.svelte.ts';

	const m = $derived(i18n.m);

	let {
		saves,
		header,
		rate,
		cards,
		more,
		onrated,
		onback,
		onnext
	}: {
		saves: QuickSaves;
		header: Snippet<[string, { label: string; act: () => void }?]>;
		/** Works to rate one by one; null for the cards to choose from. */
		rate: { card: QuickCard; halves: number }[] | null;
		cards: QuickCard[];
		more: Promise<QuickCard[]>;
		onrated: (card: QuickCard, halves: number) => void;
		onback: () => void;
		onnext: () => void;
	} = $props();

	// Quick start (#130): one work at a time; right "seen", left "not for me", up "want to",
	// down "in progress" (nothing to be in the middle of in a movie). A work seen stays to be rated.
	const FLING = { seen: 'right', want: 'up', current: 'down', skip: 'left' } as const;
	// The first cards, then the streamed ones: the queue grows on its own once the page is open
	let queue = $state<QuickCard[]>(untrack(() => rate?.map((r) => r.card) ?? [...cards]));
	let index = $state(0);
	let loadingMore = $state(untrack(() => !rate));
	untrack(() => {
		if (rate) return;
		more.then((list) => {
			const taken = new Set(queue.map((c) => c.key));
			queue.push(...list.filter((c) => !taken.has(c.key)));
			loadingMore = false;
		});
	});
	const card = $derived(queue[index]);
	const read = (c: QuickCard) => c.type === 'manga' || c.type === 'book';
	/** The card on screen is rated: every one of `rate`, or the one just marked as seen. */
	let rating = $state(untrack(() => !!rate));
	let halves = $state(untrack(() => rate?.[0]?.halves ?? 0));

	/** The choices made, to be taken back one by one. */
	const past: Choice[] = $state([]);

	/** The next card shows once this one is out of sight. */
	function leave(way: (typeof FLING)[Choice]) {
		fling = way;
		setTimeout(
			() => {
				fling = null;
				dx = dy = 0;
				if (rate && index + 1 >= queue.length) return onnext();
				index++;
				rating = !!rate;
				halves = rate?.[index]?.halves ?? 0;
			},
			reduced() ? 0 : 180
		);
	}
	const next = () => !fling && leave('right');

	function choose(choice: Choice) {
		const c = card;
		// One card at a time: a choice made while the last one flies away would land on it again
		if (!c || fling || rating || (choice === 'current' && c.type === 'movie')) return;
		haptic(choice === 'skip' ? 'tap' : 'success');
		past[index] = choice;
		dx = dy = 0;
		if (choice === 'seen') {
			rating = true;
			halves = 0;
		} else leave(FLING[choice]);
		void saves.mark(c, choice);
	}

	function undo() {
		if (fling) return;
		if (rate) {
			if (!index) return onback();
			index--;
			halves = rate[index].halves;
			return;
		}
		if (!rating) index--;
		rating = false;
		const choice = past.pop();
		if (card && choice) void saves.undo(card, choice);
	}

	// The same star again clears the rating
	async function rateCard(star: number) {
		const c = card;
		const before = halves;
		const value = (halves = star === before ? 0 : star);
		if (rate) onrated(c, value);
		if (await saves.rate(c, value)) return haptic('success');
		if (card === c) halves = before;
		if (rate) onrated(c, before);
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
		if (rating || (e.target as Element).closest('button, a')) return;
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
		// While rating, the arrow that says "seen" goes on
		if (rating) return choice === 'seen' ? void next() : undefined;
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

<div class="mx-auto flex max-w-md flex-col gap-4">
	{@render header(
		rate ? m.quickStart.rateTitle : m.quickStart.title,
		rate
			? { label: m.quickStart.back, act: undo }
			: past.length
				? { label: m.quickStart.undo, act: undo }
				: undefined
	)}
	{#if !rate}<p class="-mt-2 text-[13px] text-muted">{m.quickStart.intro}</p>{/if}

	{#if card}
		{@const seenLabel = statusName(m, 'completed', card.type)}
		{#key card.key}
			<article
				aria-label={card.title}
				class="relative flex flex-col gap-3 card p-3 select-none {rating
					? ''
					: 'touch-none'} {dragging
					? ''
					: 'motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out'}"
				style:transform
				onpointerdown={down}
				onpointermove={move}
				onpointerup={up}
				onpointercancel={up}
			>
				<!-- What is left of the screen; rating takes the stars' height from it -->
				<Poster
					src={card.posterUrl}
					title={card.title}
					type={isMediaType(card.type) ? card.type : 'movie'}
					class="pointer-events-none mx-auto rounded-xl motion-safe:transition-[width] motion-safe:duration-200 {rating
						? 'w-[min(100%,max(5.5rem,calc((100dvh-31rem)*2/3)))]'
						: 'w-[min(100%,max(6.5rem,calc((100dvh-29.5rem)*2/3)))]'}"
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
								? statusName(m, 'planned', card.type)
								: hint === 'current'
									? m.status.in_progress
									: m.quickStart.notSeen}</span
					>
				{/if}
				<div class="flex flex-col gap-1 px-1 {rating ? 'items-center text-center' : ''}">
					<div class="flex items-center gap-2">
						{#if isMediaType(card.type)}<TypeTag type={card.type} />{/if}
						{#if card.year}<span class="text-[13px] text-muted">{card.year}</span>{/if}
					</div>
					<h2 class="line-clamp-2 font-display text-xl leading-tight font-bold">{card.title}</h2>
				</div>
				{#if rating}
					<div
						class="flex flex-col items-center gap-1 border-t border-line pt-2.5"
						in:fade={{ duration: motion(200) }}
					>
						<p class="text-sm text-muted" aria-live="polite">
							{m.quickStart.yourRating(read(card))}
						</p>
						<StarRating rated={halves} onrate={rateCard} size={44} />
					</div>
				{/if}
			</article>
		{/key}

		<!-- Phones: always in sight at the bottom, where the tab bar is on the other pages -->
		<div
			use:bottombar
			class="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-line max-md:bg-surface/95 max-md:px-4 max-md:pt-3 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-md:backdrop-blur"
		>
			{#if rating}
				<div class="grid gap-2 {rate ? 'grid-cols-2' : ''}">
					{#if rate}
						<button type="button" class="btn-ghost min-h-12" onclick={onnext}
							>{m.quickStart.skipRatings}</button
						>
					{/if}
					<button
						type="button"
						class="{halves ? 'btn-accent' : 'btn-ghost'} min-h-12"
						onclick={next}>{halves ? m.quickStart.next : m.quickStart.noRating}</button
					>
				</div>
			{:else}
				<div class="grid gap-2 {card.type === 'movie' ? 'grid-cols-3' : 'grid-cols-2'}">
					<button type="button" class="btn-ghost min-h-12" onclick={() => choose('skip')}
						>{m.quickStart.notSeen}</button
					>
					<button type="button" class="btn-ghost min-h-12" onclick={() => choose('want')}
						>{statusName(m, 'planned', card.type)}</button
					>
					{#if card.type !== 'movie'}
						<button type="button" class="btn-ghost min-h-12" onclick={() => choose('current')}
							>{m.status.in_progress}</button
						>
					{/if}
					<button type="button" class="btn-accent min-h-12" onclick={() => choose('seen')}
						>{seenLabel}</button
					>
				</div>
			{/if}
		</div>
	{:else if loadingMore}
		<p class="card p-6 text-center text-muted max-sm:p-4" aria-busy="true">
			{m.quickStart.loading}
		</p>
	{:else}
		<div class="flex flex-col gap-1 card p-4 sm:p-6">
			<p class="font-display text-lg font-bold">{m.quickStart.end}</p>
			<p class="text-sm text-muted">{m.quickStart.endText}</p>
			<a href={resolve('import')} class="mt-2 text-sm">{m.quickStart.importInstead}</a>
		</div>
	{/if}
</div>
