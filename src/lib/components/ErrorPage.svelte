<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	const notFound = $derived(page.status === 404);
	// Our own error(404, '…') messages are already in the page's language
	const message = $derived(
		notFound
			? page.error?.message && page.error.message !== 'Not Found'
				? page.error.message
				: m.error.notFound
			: m.error.server
	);
</script>

<svelte:head
	><title>{notFound ? m.error.notFoundTitle : m.error.errorTitle} · Vulu</title></svelte:head
>

<section class="mx-auto flex max-w-xl flex-col items-start gap-4 py-16">
	<p class="text-muted">{m.error.status(page.status)}</p>
	<h1 class="font-display text-[40px] font-extrabold tracking-tight">
		{notFound ? m.error.notFoundTitle : m.error.oops}
	</h1>
	<p>{message}</p>
	<div class="flex flex-wrap gap-3">
		<a href={resolve('')} class="btn-accent px-6">{m.error.home}</a>
		<a href={resolve('search')} class="btn-ghost">{m.common.search}</a>
	</div>
</section>
