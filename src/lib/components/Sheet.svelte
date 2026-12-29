<script lang="ts">
	// A titled sheet: from the bottom on phones, a centred dialog on wider screens. Mounted open.
	import { onMount, type Snippet } from 'svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { sheetdrag } from '#lib/sheet.ts';

	const m = $derived(i18n.m);

	type Props = {
		title: string;
		onclose: () => void;
		/** False: something below already veils the page (the long press menu). */
		veil?: boolean;
		/** `close` closes the sheet from inside. */
		children: Snippet<[() => void]>;
	};
	let { title, onclose, veil = true, children }: Props = $props();

	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	const close = () => dialog?.close();
	onMount(() => dialog?.showModal());
</script>

<dialog
	bind:this={dialog}
	use:sheetdrag={{ lateLock: !veil }}
	aria-labelledby={id}
	{onclose}
	onclick={(e) => e.target === dialog && close()}
	class="sheet border-line bg-surface p-0 text-ink shadow-xl {veil
		? 'backdrop:bg-black/60'
		: 'backdrop:bg-transparent'} max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[26rem] md:rounded-2xl md:border"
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

<style>
	.sheet[open] {
		animation: sheet-in 220ms ease-out;
	}
	.sheet[open]::backdrop {
		animation: sheet-veil 220ms ease-out;
	}
	@media (max-width: 767.98px) {
		.sheet[open] {
			animation: sheet-up 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
		}
	}
	@keyframes sheet-in {
		from {
			opacity: 0;
			translate: 0 8px;
		}
	}
	@keyframes sheet-up {
		from {
			translate: 0 100%;
		}
	}
	@keyframes sheet-veil {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sheet[open],
		.sheet[open]::backdrop {
			animation: none;
		}
	}
</style>
