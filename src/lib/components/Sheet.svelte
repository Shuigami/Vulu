<script lang="ts">
	// A titled sheet: from the bottom on phones, a centred dialog on wider screens. Mounted open.
	import { onMount, type Snippet } from 'svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { sheetdrag } from '#lib/sheet.ts';

	const m = $derived(i18n.m);

	type Props = {
		title: string;
		onclose: () => void;
		/** `close` closes the sheet from inside. */
		children: Snippet<[() => void]>;
	};
	let { title, onclose, children }: Props = $props();

	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	const close = () => dialog?.close();
	onMount(() => dialog?.showModal());
</script>

<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby={id}
	{onclose}
	onclick={(e) => e.target === dialog && close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[26rem] md:rounded-2xl md:border"
>
	<div
		class="flex flex-col px-4 pt-2.5 pb-[var(--sheet-pb,calc(1.375rem+env(safe-area-inset-bottom)))]"
	>
		<span aria-hidden="true" class="h-1.5 w-10 shrink-0 self-center rounded-full bg-line md:hidden"
		></span>
		<div class="flex shrink-0 items-center justify-between gap-3">
			<h2 {id} class="font-display text-[22px] leading-tight font-bold">{title}</h2>
			<button
				type="button"
				class="-mr-2.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:text-ink"
				aria-label={m.common.close}
				onclick={close}
				><svg
					aria-hidden="true"
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.2"
					stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg
				></button
			>
		</div>
		{@render children(close)}
	</div>
</dialog>
