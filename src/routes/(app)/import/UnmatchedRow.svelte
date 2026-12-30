<script lang="ts">
	import { onMount } from 'svelte';
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Poster from '#lib/components/Poster.svelte';
	import { edgefade } from '#lib/edgefade.ts';
	import { statusName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { toScale, type EntryStatus, type MediaType } from '#lib/labels.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';

	/** A row the import found no work for: likely works, one tap attaches the row's data to it. */
	let {
		job,
		row
	}: {
		job: number;
		row: {
			id: string;
			label: string;
			type: MediaType;
			status: EntryStatus | null;
			score: number | null;
		};
	} = $props();
	const m = $derived(i18n.m);
	const scale = $derived(page.data.ratingScale as number);

	type Match = {
		mediaId: number | null;
		provider: string | null;
		externalId: string | null;
		type: MediaType;
		title: string;
		posterUrl: string | null;
		year: number | null;
	};
	let li: HTMLElement;
	let matches = $state<Match[] | null>(null);
	let q = $state('');
	let sending = $state(false);
	let gone = $state(false);

	async function look() {
		matches = null;
		const params = new URLSearchParams({ job: String(job), row: row.id, ...(q && { q }) });
		matches = await fetch(`${resolve('import/matches')}?${params}`)
			.then((r) => (r.ok ? r.json() : []))
			.catch(() => []);
	}
	// Asked for once the row is on screen: a long list never queues hundreds of searches
	onMount(() => {
		const io = new IntersectionObserver(([e]) => {
			if (!e.isIntersecting) return;
			io.disconnect();
			void look();
		});
		io.observe(li);
		return () => io.disconnect();
	});

	async function settle(action: string, work: Record<string, string | number> = {}) {
		sending = true;
		try {
			const res = await postAction(action, { job, row: row.id, ...work });
			const result = deserialize(await res.text());
			if (result.type !== 'success') throw new Error(action);
			gone = true;
			done();
			await invalidateAll();
		} catch {
			toastError(m.imports.matchFailed);
		}
		sending = false;
	}
	const pick = (w: Match) =>
		settle(
			'?/match',
			w.mediaId
				? { mediaId: w.mediaId }
				: { type: w.type, provider: w.provider!, externalId: w.externalId! }
		);
</script>

<li bind:this={li} class="flex min-w-0 flex-col gap-2.5 card p-3.5" hidden={gone}>
	<div class="flex items-start justify-between gap-3">
		<p class="min-w-0">
			<span class="font-semibold text-ink">{row.label}</span>
			<span class="block text-[13px] text-muted">
				{m.type[row.type]}{row.status
					? ` · ${statusName(m, row.status, row.type)}`
					: ''}{row.score !== null ? ` · ★ ${toScale(row.score, scale)}/${scale}` : ''}
			</span>
		</p>
		<button
			type="button"
			class="-my-1.5 min-h-11 shrink-0 cursor-pointer px-2 text-[13px] text-muted hover:text-ink"
			disabled={sending}
			onclick={() => settle('?/ignore')}>{m.imports.ignore}</button
		>
	</div>
	{#if matches === null}
		<p class="flex h-24 items-center text-[13px] text-muted" role="status">
			{m.imports.looking}
		</p>
	{:else if matches.length}
		<ul class="scroll-row gap-2.5!" use:edgefade aria-label={m.imports.maybe(row.label)}>
			{#each matches as w (w.mediaId ?? `${w.provider}:${w.externalId}`)}
				<li class="shrink-0">
					<button
						type="button"
						disabled={sending}
						onclick={() => pick(w)}
						class="flex w-44 cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-surface-2 p-2 text-left hover:border-accent disabled:opacity-60"
					>
						<Poster src={w.posterUrl} title={w.title} type={w.type} class="w-12 rounded-md" />
						<span class="min-w-0 text-[13px] leading-tight">
							<span class="line-clamp-3 font-semibold text-ink">{w.title}</span>
							<span class="text-muted">{m.type[w.type]}{w.year ? ` · ${w.year}` : ''}</span>
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-[13px] text-muted">{m.imports.noMatch}</p>
	{/if}
	{#if matches}
		<form
			class="flex gap-2"
			onsubmit={(ev) => {
				ev.preventDefault();
				void look();
			}}
		>
			<input
				bind:value={q}
				type="search"
				enterkeyhint="search"
				class="field min-w-0 flex-1"
				placeholder={m.imports.otherTitle}
				aria-label={m.imports.otherTitle}
			/>
			<button class="btn-ghost first-letter:uppercase" disabled={!q.trim()}
				>{m.imports.search}</button
			>
		</form>
	{/if}
</li>
