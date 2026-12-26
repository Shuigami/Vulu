<script lang="ts">
	import { sheetdrag } from '#lib/sheet.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { answerSeenWhen, seenWhen } from '#lib/seen-when.svelte.ts';

	const m = $derived(i18n.m);
	let dialog = $state<HTMLDialogElement>();

	$effect(() => {
		if (seenWhen.ask && !dialog?.open) dialog?.showModal();
		else if (!seenWhen.ask) dialog?.close();
	});
</script>

<!-- A sheet from the bottom on phones, a centred dialog on wider screens (like CompletionDate) -->
<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby="seen-when-title"
	onclose={() => seenWhen.ask && answerSeenWhen(null)}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[26rem] md:rounded-2xl md:border"
>
	<div
		class="flex flex-col gap-4 p-4 pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))] sm:p-5"
	>
		<span aria-hidden="true" class="h-1.5 w-10 self-center rounded-full bg-line md:hidden"></span>
		<h2 id="seen-when-title" class="h2">{m.seenWhen.title(seenWhen.ask?.count ?? null)}</h2>
		<div class="flex flex-col gap-2">
			<button
				type="button"
				class="btn-ghost flex-col items-start gap-0.5 rounded-2xl py-2 text-left"
				onclick={() => answerSeenWhen({ before: 'on' })}
				>{m.seenWhen.before}<small class="text-xs font-medium text-muted"
					>{m.seenWhen.beforeHint}</small
				></button
			>
			<button
				type="button"
				class="btn-ghost flex-col items-start gap-0.5 rounded-2xl py-2 text-left"
				onclick={() => answerSeenWhen({})}
				>{m.seenWhen.now}<small class="text-xs font-medium text-muted">{m.seenWhen.nowHint}</small
				></button
			>
			<button type="button" class="btn-ghost" onclick={() => dialog?.close()}
				>{m.common.cancel}</button
			>
		</div>
	</div>
</dialog>
