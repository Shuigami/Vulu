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
	const key = $derived(encodeURIComponent(trailer.key));
	const site = $derived(trailer.site === 'youtube' ? 'YouTube' : 'Dailymotion');
	/** The video's page, for trailers whose owner refuses embedding. */
	const page = $derived(
		trailer.site === 'youtube'
			? `https://www.youtube.com/watch?v=${key}`
			: `https://www.dailymotion.com/video/${key}`
	);
	/** Shown under the player while it loads (YouTube only; fetched once opened). */
	const still = $derived(
		trailer.site === 'youtube' ? `https://i.ytimg.com/vi/${key}/hqdefault.jpg` : null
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

<!-- A dark screen like a cinema's: the video as large as the window allows (16:9 within its
	 height too), a still of it while the player loads, and the video's own page when the site
	 refuses embedding. Phones: a sheet from the bottom, dragged down to close. -->
<!-- eslint-disable svelte/no-navigation-without-resolve -- links to the video's own page -->
<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-label={m.media.trailerOf(title)}
	onclose={() => (open = false)}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="max-h-none max-w-none overflow-hidden border-0 bg-neutral-950 p-0 text-white shadow-[0_32px_90px_-12px_rgb(0_0_0/0.8)] backdrop:bg-black/85 backdrop:backdrop-blur-sm motion-safe:transition-[translate,opacity,scale] motion-safe:duration-300 motion-safe:ease-out max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:rounded-t-[26px] md:m-auto md:w-[min(72rem,92vw,calc((100dvh-10rem)*16/9))] md:rounded-2xl max-md:motion-safe:starting:open:translate-y-full md:motion-safe:starting:open:scale-95 md:motion-safe:starting:open:opacity-0"
>
	<div
		class="flex flex-col gap-2 p-2 pb-[var(--sheet-pb,calc(0.5rem+env(safe-area-inset-bottom)))] md:p-3"
	>
		<span aria-hidden="true" class="h-1.5 w-10 self-center rounded-full bg-white/25 md:hidden"
		></span>
		<div class="flex items-center gap-3 pl-2">
			<p class="min-w-0 flex-1 truncate text-sm font-semibold text-white/85">
				{m.media.trailerOf(title)}
			</p>
			<a
				href={page}
				target="_blank"
				rel="noopener noreferrer"
				class="hidden shrink-0 text-xs text-white/60 underline-offset-2 hover:text-white hover:underline sm:block"
				>{m.media.watchOn(site)}</a
			>
			<button
				type="button"
				class="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
				aria-label={m.common.close}
				onclick={() => dialog?.close()}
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
		<div
			class="relative aspect-video w-full overflow-hidden rounded-xl bg-black bg-cover bg-center"
			style:background-image={open && still ? `url(${still})` : undefined}
		>
			{#if open}
				<!-- Closing removes the player, which stops the video -->
				<iframe
					{src}
					title={m.media.trailerOf(title)}
					class="absolute inset-0 size-full"
					allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
					allowfullscreen
					referrerpolicy="strict-origin-when-cross-origin"
				></iframe>
			{/if}
		</div>
		<a
			href={page}
			target="_blank"
			rel="noopener noreferrer"
			class="flex min-h-11 items-center justify-center text-sm text-white/60 sm:hidden"
			>{m.media.watchOn(site)}</a
		>
	</div>
</dialog>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
