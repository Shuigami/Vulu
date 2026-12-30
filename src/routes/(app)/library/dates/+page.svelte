<script lang="ts">
	// Finished works without a date (reached from the stats): dated in a row, each row
	// keeping its place with the date given
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Poster from '#lib/components/Poster.svelte';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import { completionText, editCompletion, type CompletedOn } from '#lib/completion.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
	// The list the page opened with: dating one must not shift the others
	// svelte-ignore state_referenced_locally
	let works = $state.raw(data.works);
	let dates = $state<Record<number, CompletedOn>>({});
	let saving = $state(false);
	type Work = (typeof data.works)[number];
	const today = new Date().toISOString().slice(0, 10);
	const left = $derived(works.filter((w) => !dates[w.mediaId]).length);
	const mediaHref = (w: Work) => resolve('/(app)/media/[id]', { id: String(w.mediaId) });

	/** A film seen when it came out: the one guess worth a button of its own. */
	const atRelease = (w: Work) => w.type === 'movie' && w.startDate && w.startDate <= today;

	async function seenAtRelease(w: Work) {
		saving = true;
		const res = await postAction(`${mediaHref(w)}?/completedDate`, { choice: 'release' }).catch(
			() => null
		);
		const result = res?.ok ? deserialize(await res.text()) : null;
		saving = false;
		if (result?.type !== 'success') return toastError(m.completion.failed);
		dates[w.mediaId] = result.data?.completed as CompletedOn;
		done();
	}
	const choose = (w: Work) =>
		editCompletion({
			mediaId: w.mediaId,
			type: w.type,
			release: w.startDate,
			onset: (date) => (dates[w.mediaId] = date)
		});
	/** The works left when more than a batch were waiting. */
	async function more() {
		await invalidateAll();
		works = data.works;
		dates = {};
		scrollTo({ top: 0 });
	}
</script>

<svelte:head><title>{m.dateAll.title} · Vulu</title></svelte:head>

<div class="mx-auto flex max-w-2xl flex-col gap-5">
	<div class="flex items-start justify-between gap-3">
		<div class="flex flex-col gap-1">
			<h1 class="h2">{m.dateAll.title}</h1>
			<p class="text-sm text-muted">{m.dateAll.intro}</p>
		</div>
		<a href={resolve('stats')} class="btn-ghost shrink-0 text-sm">{m.nav.stats}</a>
	</div>
	{#if works.length}
		<ul class="flex flex-col divide-y divide-line card px-4">
			{#each works as w (w.mediaId)}
				{@const date = dates[w.mediaId]}
				<li class="flex items-center gap-3 py-3">
					<Poster
						src={w.posterUrl}
						title={w.title}
						type={w.type}
						class="w-11 shrink-0 rounded-md"
					/>
					<div class="flex min-w-0 flex-1 flex-col gap-1">
						<!-- eslint-disable svelte/no-navigation-without-resolve -- mediaHref() resolves -->
						<a
							href={mediaHref(w)}
							class="truncate text-sm font-semibold text-ink no-underline hover:underline"
							>{w.title}</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
						<span class="flex items-center gap-2 text-xs text-muted"
							><TypeTag type={w.type} />{w.year ?? ''}</span
						>
					</div>
					{#if date}
						<button
							type="button"
							class="min-h-9 cursor-pointer text-right text-[13px] font-semibold text-ink hover:underline"
							onclick={() => choose(w)}
							>{completionText(date, w.type === 'manga' || w.type === 'book', i18n.locale)}</button
						>
					{:else}
						<div class="flex shrink-0 gap-2 max-sm:flex-col">
							{#if atRelease(w)}
								<button
									type="button"
									class="btn-ghost min-h-9 rounded-lg px-3 text-[13px]"
									disabled={saving}
									onclick={() => seenAtRelease(w)}
									>{m.completion.atRelease} · {w.startDate?.slice(0, 4)}</button
								>
							{/if}
							<button
								type="button"
								class="btn-ghost min-h-9 rounded-lg px-3 text-[13px]"
								onclick={() => choose(w)}>{m.dateAll.choose}</button
							>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if data.total > works.length || !left}
			<div class="flex justify-center">
				{#if data.total > works.length}
					<button type="button" class="btn-ghost" onclick={more}>{m.dateAll.more}</button>
				{:else}
					<p class="text-sm font-semibold">{m.dateAll.nothing}</p>
				{/if}
			</div>
		{/if}
	{:else}
		<p class="card p-6 text-center font-semibold">{m.dateAll.nothing}</p>
	{/if}
</div>
