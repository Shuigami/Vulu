<script lang="ts" module>
	export type ImportState = {
		status: string;
		error: string | null;
		stats: {
			total?: number;
			imported?: number;
			kept?: number;
			unmatched?: number;
			anime?: { done: number; total: number }; // Trakt: matching anime on AniList first
		};
	};
</script>

<script lang="ts">
	import Progress from '#lib/components/Progress.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	/** How far an import is, or how it ended (import page, home page). */
	let { job }: { job: ImportState } = $props();
	const m = $derived(i18n.m);
	const errorText = $derived(m.imports.jobErrors);
</script>

{#if job.status === 'running' && job.stats.anime && !job.stats.total}
	<div class="mt-2 flex max-w-md items-center gap-3">
		<div class="flex-1">
			<Progress
				value={job.stats.anime.done}
				max={job.stats.anime.total}
				label={m.imports.animeMatched}
			/>
		</div>
		<span class="text-[13px] text-muted tabular-nums">
			{m.imports.animeCount(job.stats.anime.done, job.stats.anime.total)}
		</span>
	</div>
{:else if job.status === 'running' && job.stats.total}
	{@const done = (job.stats.imported ?? 0) + (job.stats.kept ?? 0) + (job.stats.unmatched ?? 0)}
	<div class="mt-2 flex max-w-md items-center gap-3">
		<div class="flex-1">
			<Progress value={done} max={job.stats.total} label={m.imports.progress} />
		</div>
		<span class="text-[13px] text-muted tabular-nums">{done} / {job.stats.total}</span>
	</div>
{:else if job.status === 'done'}
	<p class="text-muted">
		{m.imports.summary(
			job.stats.imported ?? 0,
			job.stats.kept ?? 0,
			job.stats.unmatched ?? 0,
			job.stats.total ?? 0
		)}
	</p>
{:else if job.status === 'failed'}
	<p class="text-danger">{errorText[job.error ?? ''] ?? m.imports.failed}</p>
{/if}
