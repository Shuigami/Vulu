<script lang="ts">
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import Poster from './Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import { undoable, undoLast } from '#lib/undo.svelte.ts';
	import type { TonightPick } from '#lib/server/tonight.ts';

	type Side = 'watch' | 'read';
	/** "Tonight" (#134): what fits the time available, from the member's library. */
	let {
		picks,
		pending,
		onplus,
		onstatus
	}: {
		picks: Record<Side, Record<number, TonightPick[]> | null>;
		pending: number | null;
		onplus: (p: TonightPick) => void;
		onstatus: (p: TonightPick, status: 'in_progress' | 'completed') => void;
	} = $props();
	const m = $derived(i18n.m);
	const SHOWN = 3;
	let asked = $state<Side>('watch');
	const side = $derived<Side>(picks[asked] ? asked : asked === 'watch' ? 'read' : 'watch');
	const both = $derived(!!picks.watch && !!picks.read);
	const choices = $derived(Object.keys(picks[side] ?? {}).map(Number));
	let minutes = $state(60);
	const all = $derived(picks[side]?.[minutes] ?? []);
	// "Something else": the next three, back to the best ones after the last
	let turn = $state(0);
	const turns = $derived(Math.max(1, Math.ceil(all.length / SHOWN)));
	const shown = $derived(all.slice((turn % turns) * SHOWN, (turn % turns) * SHOWN + SHOWN));
	const amount = (p: TonightPick) =>
		p.type === 'movie'
			? m.tonight.movie
			: p.unit === 'page'
				? m.tonight.pages(p.count)
				: p.unit === 'chapter'
					? m.tonight.chapters(p.count)
					: m.tonight.episodes(p.count);
</script>

<section aria-labelledby="tonight" class="flex flex-col gap-2.5 sm:gap-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h2 id="tonight" class="h2">{m.tonight.title}</h2>
		<div class="flex flex-wrap items-center gap-2">
			{#if both}
				<div
					role="group"
					aria-label={m.tonight.side}
					class="flex gap-1 rounded-full bg-surface-2 p-1"
				>
					{#each ['watch', 'read'] as const as x (x)}
						<button
							type="button"
							aria-pressed={x === side}
							class="cursor-pointer rounded-full px-3 py-1 text-sm font-medium {x === side
								? 'bg-surface text-ink shadow-sm'
								: 'bg-transparent text-muted hover:text-ink'}"
							onclick={() => {
								asked = x;
								turn = 0;
							}}>{m.tonight[x]}</button
						>
					{/each}
				</div>
			{/if}
			<div
				role="group"
				aria-label={m.tonight.time}
				class="flex gap-1 rounded-full bg-surface-2 p-1"
			>
				{#each choices as n (n)}
					<button
						type="button"
						aria-pressed={n === minutes}
						class="cursor-pointer rounded-full px-3 py-1 text-sm font-medium {n === minutes
							? 'bg-surface text-ink shadow-sm'
							: 'bg-transparent text-muted hover:text-ink'}"
						onclick={() => {
							minutes = n;
							turn = 0;
						}}>{m.tonight.minutes(n)}</button
					>
				{/each}
			</div>
		</div>
	</div>
	{#if shown.length}
		<ul class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{#each shown as p (p.entryId)}
				<li
					class="relative flex items-center gap-3 card p-2.5"
					data-tonight={p.entryId}
					use:workmenu={{ work: workOf(p) }}
				>
					<a
						href={resolve('/(app)/media/[id]', { id: String(p.mediaId) })}
						class="absolute inset-0 rounded-2xl"><span class="sr-only">{p.title}</span></a
					>
					<Poster src={p.posterUrl} title={p.title} type={p.type} class="w-12 rounded-md" />
					<div class="flex min-w-0 flex-1 flex-col">
						<span class="truncate font-semibold text-ink" aria-hidden="true">{p.title}</span>
						<span class="text-[13px] text-muted">
							{amount(p)} · {m.tonight.duration(p.minutes)}
						</span>
					</div>
					{#if undoable(p.entryId)}
						<button
							type="button"
							class="relative z-10 btn-ghost"
							aria-label={m.home.undoLabel(p.title)}
							onclick={() => undoLast()}>{m.common.undo}</button
						>
					{/if}
					{#if p.unit === 'page' && p.status === 'in_progress'}
						<!-- The page is typed on the book's own card -->
					{:else if p.type !== 'movie' && p.status === 'in_progress'}
						<button
							type="button"
							class="relative z-10 btn-accent min-w-14"
							disabled={pending === p.entryId}
							aria-busy={pending === p.entryId}
							aria-label={p.unit
								? m.home.plusOne(m.unitOne.manga ?? '', p.title)
								: m.tonight.plusOneLabel(p.title)}
							onclick={() => onplus(p)}>{m.tonight.plusOne}</button
						>
					{:else if p.status === 'planned'}
						<button
							type="button"
							class="relative z-10 btn-ghost"
							disabled={pending === p.entryId}
							aria-busy={pending === p.entryId}
							aria-label={m.tonight.startLabel(p.title)}
							onclick={() => onstatus(p, 'in_progress')}>{m.tonight.start}</button
						>
					{:else}
						<button
							type="button"
							class="relative z-10 btn-ghost"
							disabled={pending === p.entryId}
							aria-busy={pending === p.entryId}
							aria-label={m.tonight.seenLabel(p.title)}
							onclick={() => onstatus(p, 'completed')}>{m.tonight.seen}</button
						>
					{/if}
				</li>
			{/each}
		</ul>
		{#if turns > 1}
			<button type="button" class="btn-ghost self-start text-sm" onclick={() => turn++}
				>{m.tonight.other}</button
			>
		{/if}
	{:else}
		<p class="text-sm text-muted">{m.tonight.nothing}</p>
	{/if}
</section>
