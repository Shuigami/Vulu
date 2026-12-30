<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { LOCALES, localeName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	// "EN / FR" (header signed out, footer, sign-in pages) or chips with the names (`names`, settings). A plain form
	// that works without JavaScript, sent in the background when it can be.
	let { names = false }: { names?: boolean } = $props();

	async function onsubmit(e: SubmitEvent) {
		e.preventDefault();
		const body = new FormData(e.currentTarget as HTMLFormElement, e.submitter);
		await fetch(resolve('locale'), {
			method: 'POST',
			body,
			headers: { 'x-requested-with': 'fetch' }
		});
		await invalidateAll();
		document.documentElement.lang = i18n.locale;
	}
</script>

<form
	method="post"
	action={resolve('locale')}
	class="flex flex-wrap items-center {names ? 'gap-2' : 'gap-1'}"
	aria-label={i18n.m.common.language}
	{onsubmit}
>
	<input type="hidden" name="redirectTo" value={page.url.pathname + page.url.search} />
	{#each LOCALES as l, i (l)}
		{@const current = l === i18n.locale}
		{#if names}
			<button
				name="locale"
				value={l}
				lang={l}
				aria-pressed={current}
				class={current ? 'chip-on' : 'chip'}>{localeName[l]}</button
			>
		{:else}
			{#if i}<span aria-hidden="true">/</span>{/if}
			<button
				name="locale"
				value={l}
				lang={l}
				aria-pressed={current}
				aria-label={localeName[l]}
				class="min-h-9 cursor-pointer px-1 uppercase {current
					? 'font-bold text-ink'
					: 'text-muted hover:text-ink'}">{l}</button
			>
		{/if}
	{/each}
</form>
