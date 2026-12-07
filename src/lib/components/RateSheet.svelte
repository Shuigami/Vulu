<script lang="ts">
	import { sheetdrag } from '#lib/sheet.ts';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { deserialize } from '$app/forms';
	import StarRating from '#lib/components/StarRating.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { rating } from '#lib/rating.svelte.ts';
	import { postAction, toast, toastError } from '#lib/toast.svelte.ts';

	const m = $derived(i18n.m);

	let dialog = $state<HTMLDialogElement>();
	let heading = $state<HTMLHeadingElement>();
	let pending = $state(false);
	let halves = $state(0);
	let review = $state('');

	const target = $derived(rating.target);
	const read = $derived(target?.type === 'manga' || target?.type === 'book');

	$effect(() => {
		if (target && !dialog?.open) {
			halves = 0;
			review = '';
			dialog?.showModal();
			// Not on the first half star: its focus ring would look like a rating already picked
			heading?.focus();
		}
	});

	async function save() {
		const t = target;
		if (!t || pending || !halves) return;
		pending = true;
		const action = `${resolve('/(app)/media/[id]', { id: String(t.mediaId) })}?/rate`;
		const res = await postAction(action, { halves, review }).catch(() => null);
		const result = res?.ok ? deserialize(await res.text()) : null;
		pending = false;
		if (result?.type !== 'success') return toastError(m.rate.failed);
		dialog?.close();
		toast(m.rate.saved);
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
				{m.rate.title(read)}
			</h2>
			<p class="line-clamp-2 text-sm text-muted">{target?.title}</p>
		</div>
		<div class="flex justify-center py-1">
			<StarRating rated={halves} onrate={(h) => (halves = h === halves ? 0 : h)} size={40} />
		</div>
		<label class="flex flex-col gap-1.5 text-sm text-muted">
			{m.rate.review}
			<textarea
				bind:value={review}
				name="review"
				rows="2"
				maxlength="5000"
				class="field min-h-20 resize-y py-2 text-ink"></textarea>
		</label>
		<div class="grid grid-cols-2 gap-2">
			<button type="button" class="btn-ghost" onclick={() => dialog?.close()}>{m.rate.later}</button
			>
			<button class="btn-accent" disabled={!halves || pending} aria-busy={pending}
				>{m.common.save}</button
			>
		</div>
	</form>
</dialog>
