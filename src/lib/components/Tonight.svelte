<script lang="ts">
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import Poster from './Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import { undoable, undoLast } from '#lib/undo.svelte.ts';
	import type { TonightPick } from '#lib/server/tonight.ts';

	/** "Tonight" (#134): what fits the time available, from the member's library. */
	let {
		picks,
		pending,
		onplus,
		onstatus
	}: {
		picks: Record<number, TonightPick[]>;
		pending: number | null;
		onplus: (p: TonightPick) => void;
		onstatus: (p: TonightPick, status: 'in_progress' | 'completed') => void;
	} = $props();
	const m = $derived(i18n.m);
	const choices = $derived(Object.keys(picks).map(Number));
	let minutes = $state(60);
	const shown = $derived(picks[minutes] ?? []);
</script>

<section aria-labelledby="tonight" class="flex flex-col gap-2.5 sm:gap-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h2 id="tonight" class="h2">{m.tonight.title}</h2>
		<div role="group" aria-label={m.tonight.time} class="flex gap-1 rounded-full bg-surface-2 p-1">
			{#each choices as n (n)}
				<button
					type="button"
					aria-pressed={n === minutes}
					class="cursor-pointer rounded-full px-3 py-1 text-sm font-medium {n === minutes
						? 'bg-surface text-ink shadow-sm'
						: 'bg-transparent text-muted hover:text-ink'}"
					onclick={() => (minutes = n)}>{m.tonight.minutes(n)}</button
				>
			{/each}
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
							{p.type === 'movie' ? m.tonight.movie : m.tonight.episodes(p.count)} · {m.tonight.duration(
								p.minutes
							)}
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
					{#if p.type !== 'movie' && p.status === 'in_progress'}
						<button
							type="button"
							class="relative z-10 btn-accent min-w-14"
							disabled={pending === p.entryId}
							aria-busy={pending === p.entryId}
							aria-label={m.tonight.plusOneLabel(p.title)}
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
	{:else}
		<p class="text-sm text-muted">{m.tonight.nothing}</p>
	{/if}
</section>
