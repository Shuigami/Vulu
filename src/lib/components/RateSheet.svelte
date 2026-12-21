<script lang="ts">
	import { sheetdrag } from '#lib/sheet.ts';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { deserialize } from '$app/forms';
	import StarRating from '#lib/components/StarRating.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { rating } from '#lib/rating.svelte.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';

	const m = $derived(i18n.m);

	let dialog = $state<HTMLDialogElement>();
	let heading = $state<HTMLHeadingElement>();
	let pending = $state(false);
	let halves = $state(0);
	let review = $state('');
	let spoiler = $state(false);

	const target = $derived(rating.target);
	const read = $derived(target?.type === 'manga' || target?.type === 'book');

	$effect(() => {
		if (target && !dialog?.open) {
			halves = target.edit?.halves ?? 0;
			review = target.edit?.review ?? '';
			spoiler = target.edit?.spoiler ?? false;
			dialog?.showModal();
			// Not on the first half star: its focus ring would look like a rating already picked
			heading?.focus();
		}
	});

	async function save() {
		const t = target;
		if (!t || pending || !halves) return;
		pending = true;
		// An episode: stars only, on the episode page's action
		const action = t.episode
			? `${resolve('/(app)/media/[id]/episodes/[episodeId]', { id: String(t.mediaId), episodeId: String(t.episode.id) })}?/rate`
			: `${resolve('/(app)/media/[id]', { id: String(t.mediaId) })}?/rate`;
		const fields: Record<string, string | number> = t.episode
			? { halves }
			: t.edit
				? { halves, review, edit: 1, ...(spoiler && { reviewSpoiler: 'on' }) }
				: { halves, review };
		const res = await postAction(action, fields).catch(() => null);
		const result = res?.ok ? deserialize(await res.text()) : null;
		pending = false;
		if (result?.type !== 'success') return toastError(m.rate.failed);
		dialog?.close();
		done();
		await invalidateAll();
	}
</script>

<!-- A sheet from the bottom on phones, a centred dialog on wider screens (like CompletionDate) -->
<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby="rate-title"
	onclose={() => (rating.target = null)}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[26rem] md:rounded-2xl md:border"
>
	<form
		class="flex flex-col gap-4 p-4 pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))] sm:p-5"
		onsubmit={(e) => {
			e.preventDefault();
			save();
		}}
	>
		<span aria-hidden="true" class="h-1.5 w-10 self-center rounded-full bg-line md:hidden"></span>
		<div class="flex flex-col gap-1">
			<h2 id="rate-title" class="h2 outline-none" tabindex="-1" bind:this={heading}>
				{target?.episode
					? m.rate.episodeTitle(target.episode.label)
					: target?.edit
						? m.rate.editTitle
						: m.rate.title(read)}
			</h2>
			<p class="line-clamp-2 text-sm text-muted">
				{target?.title}{#if target?.episode?.title}{` · ${target.episode.title}`}{/if}
			</p>
		</div>
		<div class="flex justify-center py-1">
			<StarRating rated={halves} onrate={(h) => (halves = h === halves ? 0 : h)} size={40} />
		</div>
		{#if !target?.episode}<label class="flex flex-col gap-1.5 text-sm text-muted">
				{target?.edit ? m.rate.reviewEdit : m.rate.review}
				<textarea
					bind:value={review}
					name="review"
					rows={target?.edit ? 5 : 2}
					maxlength="5000"
					class="field min-h-20 resize-y py-2 text-ink"></textarea>
			</label>{/if}
		{#if target?.edit}
			<label class="flex items-center gap-2.5 text-sm">
				<input type="checkbox" bind:checked={spoiler} class="size-4 accent-accent" />
				{m.media.spoilers} <span class="text-muted">· {m.media.spoilersHidden}</span>
			</label>
		{/if}
		<div class="grid grid-cols-2 gap-2">
			<button type="button" class="btn-ghost" onclick={() => dialog?.close()}
				>{target?.edit ? m.common.cancel : m.rate.later}</button
			>
			<button class="btn-accent" disabled={!halves || pending} aria-busy={pending}
				>{m.common.save}</button
			>
		</div>
	</form>
</dialog>
