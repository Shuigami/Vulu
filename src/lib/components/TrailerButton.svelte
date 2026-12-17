<script lang="ts">
	import { sheetdrag } from '#lib/sheet.ts';
	import type { Trailer } from '#lib/server/providers/types.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	/**
	 * A work's trailer (#184): a button that opens the video in a dialog (a sheet on phones).
	 * The player is only loaded once opened, so nothing reaches YouTube before a tap.
	 */
	let {
		trailer,
		title,
		onImage = false
	}: {
		trailer: Trailer;
		title: string;
		/** Over the backdrop: a translucent pill in its corner, like a player's. */
		onImage?: boolean;
	} = $props();
	let dialog = $state<HTMLDialogElement>();
	let open = $state(false);
	const src = $derived(
		trailer.site === 'youtube'
			? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.key)}?autoplay=1&rel=0`
			: `https://www.dailymotion.com/embed/video/${encodeURIComponent(trailer.key)}?autoplay=1`
	);
</script>

<button
	type="button"
	class={onImage
		? 'absolute top-3 right-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-black/55 px-4 text-sm font-semibold text-white backdrop-blur-md transition-colors hover:bg-black/70 sm:top-5 sm:right-5'
		: 'btn-ghost gap-2'}
	onclick={() => {
		open = true;
		dialog?.showModal();
	}}
>
	<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"
		><path d="M7 4.5v15l12.5-7.5z" /></svg
	>
	{m.media.trailer}
</button>

<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-label={m.media.trailerOf(title)}
	onclose={() => (open = false)}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/70 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[min(56rem,92vw)] md:rounded-2xl md:border"
>
	<div
		class="flex flex-col gap-3 p-3 pb-[var(--sheet-pb,calc(0.75rem+env(safe-area-inset-bottom)))]"
	>
		<div class="flex items-center justify-between gap-3 pl-1">
			<p class="truncate font-semibold">{m.media.trailerOf(title)}</p>
			<button type="button" class="btn-ghost shrink-0" onclick={() => dialog?.close()}
				>{m.media.close}</button
			>
		</div>
		{#if open}
			<!-- Closing removes the player, which stops the video -->
			<iframe
				{src}
				title={m.media.trailerOf(title)}
				class="aspect-video w-full rounded-xl bg-black"
				allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
				allowfullscreen
				referrerpolicy="strict-origin-when-cross-origin"
			></iframe>
		{/if}
	</div>
</dialog>
