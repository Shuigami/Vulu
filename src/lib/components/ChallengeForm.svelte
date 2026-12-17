<script lang="ts">
	import { enhance } from '$app/forms';
	import { done } from '#lib/toast.svelte.ts';
	import { MEDIA_TYPES } from '#lib/labels.ts';
	import type { ChallengeGoal } from '#lib/server/challenges.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	// The yearly goals form (#81), posting the page's `?/challenge` (stats, settings)
	let {
		year,
		goals,
		error,
		onsaved,
		oncancel
	}: {
		year: number;
		goals: ChallengeGoal[];
		error?: string;
		onsaved?: () => void;
		oncancel?: () => void;
	} = $props();
	const m = $derived(i18n.m);
</script>

<form
	method="post"
	action="?/challenge"
	class="flex flex-col gap-3"
	use:enhance={() =>
		async ({ result, update }) => {
			await update({ reset: false });
			if (result.type === 'success') {
				onsaved?.();
				done();
			}
		}}
>
	<input type="hidden" name="year" value={year} />
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
		{#each MEDIA_TYPES as t (`${year}-${t}`)}
			<label class="flex flex-col gap-1.5 text-[13px] text-muted">
				{m.typePlural[t]}
				<input
					name={t}
					type="number"
					inputmode="numeric"
					min="0"
					max="10000"
					step="1"
					value={goals.find((g) => g.type === t)?.goal ?? ''}
					class="field tabular-nums"
				/>
			</label>
		{/each}
	</div>
	<p class="text-[13px] text-muted">{m.challenge.hint}</p>
	{#if error}<p role="alert" class="text-sm text-danger">{error}</p>{/if}
	<div class="flex flex-wrap gap-3">
		<button class="btn-accent">{m.challenge.save}</button>
		{#if oncancel}<button type="button" class="btn-ghost" onclick={oncancel}
				>{m.common.cancel}</button
			>{/if}
	</div>
</form>
