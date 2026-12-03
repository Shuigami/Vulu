<script lang="ts">
	import type { MediaType } from '#lib/labels.ts';
	import type { ChallengeGoal } from '#lib/server/challenges.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	// The yearly challenge (#81): one bar per media type with a goal (stats page, profile)
	let { goals }: { goals: ChallengeGoal[] } = $props();
	const m = $derived(i18n.m);
	const bg: Record<MediaType, string> = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	};
</script>

<ul class="flex flex-col gap-4">
	{#each goals as g (g.type)}
		<li class="flex flex-col gap-1.5">
			<div class="flex items-baseline justify-between gap-3 text-sm">
				<span class="font-semibold">{m.typePlural[g.type]}</span>
				<span class="text-muted tabular-nums">
					{#if g.done >= g.goal}<span class="font-semibold text-success"
							>{m.challenge.reached} ·</span
						>{/if}
					<strong class="font-semibold text-ink">{g.done}</strong> / {g.goal}
				</span>
			</div>
			<div
				role="progressbar"
				aria-label={m.challenge.progress(m.typePlural[g.type], g.done, g.goal)}
				aria-valuenow={Math.min(g.done, g.goal)}
				aria-valuemin={0}
				aria-valuemax={g.goal}
				class="h-2 overflow-hidden rounded-full bg-line"
			>
				<div
					class="h-full rounded-full {bg[g.type]}"
					style:width="{Math.min(100, (g.done / g.goal) * 100)}%"
				></div>
			</div>
		</li>
	{/each}
</ul>
