<script lang="ts">
	// Finished works without a score, one by one: stars save and move on, "Skip" leaves it unrated
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Poster from '#lib/components/Poster.svelte';
	import StarRating from '#lib/components/StarRating.svelte';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { libraryQuery } from '#lib/library-query.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';
	import { forgetRating } from '#lib/rating.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
	// The list the page opened with: rating one must not shift the others
	// svelte-ignore state_referenced_locally
	let works = $state(data.works);
	// svelte-ignore state_referenced_locally
	const total = data.total;
	let at = $state(0);
	let rated = $state<Record<number, number>>({});
	let saving = $state(false);
	const work = $derived(works[at]);
	const ratedCount = $derived(Object.keys(rated).length);
	const library = $derived(`${resolve('library')}?${libraryQuery({ type: data.type })}`);

	async function rate(halves: number) {
		if (saving || !work) return;
		const { mediaId } = work;
		saving = true;
		const before = rated[mediaId];
		rated[mediaId] = halves;
		try {
			const res = await postAction(
				`${resolve('/(app)/media/[id]', { id: String(mediaId) })}?/rate`,
				{ halves }
			);
			if (deserialize(await res.text()).type !== 'success') throw new Error('rate');
			forgetRating(mediaId, null);
			done();
			// The stars are seen filled before the next work comes
			await new Promise((r) => setTimeout(r, 350));
			at++;
		} catch {
			if (before === undefined) delete rated[mediaId];
			else rated[mediaId] = before;
			toastError(m.rateAll.failed);
		}
		saving = false;
	}
	/** The works left when more than a batch were waiting. */
	async function more() {
		await invalidateAll();
		works = data.works.filter((w) => !(w.mediaId in rated));
		at = 0;
	}
</script>

<svelte:head><title>{m.rateAll.title} · Vulu</title></svelte:head>

<div class="mx-auto flex max-w-md flex-col items-center gap-3 text-center sm:gap-5">
	<div class="flex w-full items-center justify-between gap-3">
		<h1 class="text-left h2 max-sm:text-xl">{m.rateAll.title}</h1>
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
		<a href={library} class="btn-ghost text-sm">{m.rateAll.stop}</a>
	</div>
	{#if work}
		<p class="self-start text-sm text-muted tabular-nums" aria-live="polite">
			{m.rateAll.progress(at + 1, Math.min(total, works.length))}
		</p>
		{#key work.mediaId}
			<Poster
				src={work.posterUrl}
				title={work.title}
				type={work.type}
				class="w-30 rounded-2xl sm:w-44"
			/>
			<div class="flex flex-col items-center gap-1.5">
				<a
					href={resolve('/(app)/media/[id]', { id: String(work.mediaId) })}
					class="font-display text-2xl leading-tight font-bold text-ink no-underline hover:underline"
					>{work.title}</a
				>
				<p class="flex items-center gap-2 text-sm text-muted">
					<TypeTag type={work.type} />{work.year ?? ''}
				</p>
			</div>
			<StarRating rated={rated[work.mediaId] ?? 0} onrate={rate} size={48} />
		{/key}
		<div class="flex w-full gap-2.5">
			<button type="button" class="btn-ghost flex-1" disabled={!at || saving} onclick={() => at--}
				>{m.rateAll.previous}</button
			>
			<button type="button" class="btn-ghost flex-1" disabled={saving} onclick={() => at++}
				>{m.rateAll.skip}</button
			>
		</div>
	{:else}
		<div class="flex w-full flex-col items-center gap-3 card p-6">
			<p class="text-lg font-bold text-ink">
				{ratedCount ? m.rateAll.finished(ratedCount) : m.rateAll.nothing}
			</p>
			<div class="flex flex-wrap justify-center gap-2">
				{#if works.length === 50 && total > 50}
					<button type="button" class="btn-accent" onclick={more}>{m.rateAll.more}</button>
				{/if}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
				<a href={library} class="btn-ghost">{m.nav.library}</a>
			</div>
		</div>
	{/if}
</div>
