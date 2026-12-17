<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { MEDIA_TYPES, type MediaType } from '#lib/labels.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
	let exportType = $state<MediaType | null>(null);
	let copied = $state<string | null>(null);
	// In the page's language: embeds send no cookie
	const widgetPath = $derived(
		`${resolve('/(app)/u/[username]/now.png', { username: data.username })}?lang=${i18n.locale}`
	);
	const widgetUrl = $derived(`${page.url.origin}${widgetPath}`);
</script>

<ul class="flex flex-col divide-y divide-line overflow-hidden card">
	{#each [{ href: resolve('import'), label: m.nav.import, help: m.settings.importHelp }, { href: resolve('integrations'), label: m.nav.integrations, help: m.settings.integrationsHelp }] as l (l.href)}
		<li>
			<a
				href={l.href}
				class="flex min-h-14 items-center gap-3 px-4 py-3 text-ink no-underline hover:bg-line/40"
			>
				<span class="flex min-w-0 flex-1 flex-col">
					<span class="font-semibold">{l.label}</span>
					<span class="text-[13px] text-muted">{l.help}</span>
				</span>
				<span aria-hidden="true" class="text-lg text-muted">›</span>
			</a>
		</li>
	{/each}
</ul>

<section id="export" class="flex flex-col gap-3 card p-5 max-sm:p-4" aria-labelledby="export-title">
	<h2 id="export-title" class="h2">{m.settings.export}</h2>
	<p class="text-sm text-muted">
		{m.settings.exportHelp}
	</p>
	<div class="flex flex-wrap gap-2" role="radiogroup" aria-label={m.settings.exportTypes}>
		{#each [null, ...MEDIA_TYPES] as t (t)}
			<button
				type="button"
				role="radio"
				aria-checked={exportType === t}
				class={exportType === t ? 'chip-on' : 'chip'}
				onclick={() => (exportType = t)}>{t ? m.typePlural[t] : m.quickAdd.all}</button
			>
		{/each}
	</div>
	<div class="flex flex-wrap gap-3">
		{#each ['json', 'csv'] as format (format)}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
			<a
				class="btn-ink no-underline"
				href="{resolve('/(app)/settings/export.[format]', { format })}{exportType
					? `?type=${exportType}`
					: ''}"
				download>{format.toUpperCase()}</a
			>
		{/each}
	</div>
</section>

<!-- "Now watching / reading" widget (#79) to embed elsewhere -->
<section class="flex flex-col gap-3 card p-5 max-sm:p-4" aria-labelledby="widget-title">
	<h2 id="widget-title" class="h2">{m.settings.widget}</h2>
	{#if data.profileVisibility === 'private'}
		<p class="text-sm text-muted">{m.settings.widgetPrivate}</p>
	{:else}
		<p class="text-sm text-muted">{m.settings.widgetHelp}</p>
		<img
			src={widgetPath}
			alt={m.settings.widget}
			width="600"
			height="176"
			class="h-auto w-full max-w-[600px] rounded-xl border border-line"
		/>
		{#each [{ label: m.settings.widgetUrl, text: widgetUrl }, { label: 'Markdown', text: `[![Vulu](${widgetUrl})](${page.url.origin}${resolve('/(app)/u/[username]', { username: data.username })})` }] as f (f.label)}
			<label class="flex flex-col gap-1.5 text-sm">
				{f.label}
				<span class="flex gap-2">
					<input readonly value={f.text} class="field min-w-0 flex-1 font-mono text-[13px]" />
					<button
						type="button"
						class="btn-ghost text-sm"
						onclick={async () => {
							await navigator.clipboard.writeText(f.text);
							copied = f.label;
							setTimeout(() => (copied = null), 2000);
						}}>{copied === f.label ? m.integrations.copied : m.integrations.copy}</button
					>
				</span>
			</label>
		{/each}
	{/if}
</section>
