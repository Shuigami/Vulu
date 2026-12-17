<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Poster from '#lib/components/Poster.svelte';
	import { BOOK_UNITS, RATING_SCALES, SPOILER_MODES } from '#lib/labels.ts';
	import { done } from '#lib/toast.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import ChoiceGroup from '../ChoiceGroup.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
</script>

<div class="flex flex-col gap-6 card p-5 max-sm:p-4">
	<p class="text-[13px] text-muted">{m.settings.saveHint}</p>
	<ChoiceGroup
		name="ratingScale"
		legend={m.settings.scale}
		value={data.ratingScale}
		options={RATING_SCALES.map((s) => ({
			value: s,
			label: m.settings.outOf(s),
			help: m.settings.scaleHelp[s]
		}))}
		note={m.settings.converted}
	/>
	<ChoiceGroup
		name="spoilers"
		legend={m.settings.spoilers}
		value={data.spoilers}
		options={SPOILER_MODES.map((s) => ({
			value: s,
			label: m.settings.spoilerModes[s].label,
			help: m.settings.spoilerModes[s].help
		}))}
		note={m.settings.spoilersHelp}
	/>
	<ChoiceGroup
		name="bookUnit"
		legend={m.settings.bookUnit}
		value={data.bookUnit}
		options={BOOK_UNITS.map((u) => ({
			value: u,
			label: m.settings.bookUnits[u].label,
			help: m.settings.bookUnits[u].help
		}))}
		note={m.settings.bookUnitHelp}
	/>
</div>

<section class="flex flex-col gap-3 card p-5 max-sm:p-4" aria-labelledby="muted-title">
	<div class="flex flex-col gap-1">
		<h2 id="muted-title" class="h2">{m.settings.muted}</h2>
		<p class="text-sm text-muted">{m.settings.mutedHelp}</p>
	</div>
	{#if data.muted.length}
		<ul class="flex flex-col divide-y divide-line">
			{#each data.muted as w (w.entryId)}
				<li class="flex items-center gap-3 py-2">
					<Poster
						src={w.posterUrl}
						title={w.title}
						type={w.type}
						class="w-10 shrink-0 rounded-md"
					/>
					<a
						href={resolve('/(app)/media/[id]', { id: String(w.mediaId) })}
						class="min-w-0 flex-1 truncate text-sm font-semibold text-ink no-underline">{w.title}</a
					>
					<form
						method="post"
						action="?/unmute"
						use:enhance={() =>
							async ({ result, update }) => {
								await update();
								if (result.type === 'success') done();
							}}
					>
						<input type="hidden" name="entryId" value={w.entryId} />
						<button class="btn-ghost min-h-10 text-sm">{m.settings.unmute}</button>
					</form>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted">{m.settings.noMuted}</p>
	{/if}
</section>
