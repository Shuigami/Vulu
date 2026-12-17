<script lang="ts">
	import { enhance } from '$app/forms';
	import { intlLocale } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();
	let copied = $state<string | null>(null);
	const confirmations = $derived({
		regenerate: {
			question: m.integrations.regenerateQ,
			action: m.integrations.generate,
			danger: false
		},
		remove: { question: m.integrations.removeQ, action: m.common.delete, danger: true }
	});
	let confirming = $state<'regenerate' | 'remove' | null>(null);

	const resultText = $derived(m.integrations.results);
	const dateFormat = $derived(
		new Intl.DateTimeFormat(intlLocale[i18n.locale], {
			dateStyle: 'short',
			timeStyle: 'short',
			timeZone: 'Europe/Paris'
		})
	);

	async function copy(text: string, what: string) {
		await navigator.clipboard.writeText(text);
		copied = what;
		setTimeout(() => (copied = null), 2000);
	}
	const field = 'field';
</script>

<svelte:head><title>{m.nav.integrations} · Vulu</title></svelte:head>

<h1 class="sr-only">{m.nav.integrations}</h1>

<section class="max-w-3xl card p-4 sm:p-6" aria-labelledby="jellyfin-title">
	<h2 id="jellyfin-title" class="h2">Jellyfin</h2>
	<p class="mt-2.5 text-muted">
		{m.integrations.intro}
	</p>

	{#if !data.jellyfin}
		<form method="post" action="?/create" use:enhance class="mt-3">
			<button class="btn-accent">{m.integrations.enable}</button>
		</form>
	{:else}
		<ol class="mt-4 list-decimal space-y-3 pl-5 text-sm">
			<li>
				{m.integrations.step1[0]}<strong>Webhook</strong>{m.integrations.step1[1]}
			</li>
			<li>
				{m.integrations.step2[0]}<strong>Generic</strong>{m.integrations.step2[1]}
				<div class="mt-1 flex gap-2">
					<input
						readonly
						value={data.jellyfin.webhookUrl}
						class="{field} min-w-0 flex-1 font-mono text-xs"
						aria-label={m.integrations.webhookUrl}
					/>
					<button
						type="button"
						class="btn-ghost min-h-10 px-3 text-xs"
						onclick={() => copy(data.jellyfin!.webhookUrl, 'url')}
					>
						{copied === 'url' ? m.integrations.copied : m.integrations.copy}
					</button>
				</div>
				<p class="mt-1 text-xs text-muted">
					{m.integrations.secret}
				</p>
			</li>
			<li>
				{m.integrations.step3[0]}<strong>Playback Stop</strong>{m.integrations.step3[1]}<strong
					>User Data Saved</strong
				>{m.integrations.step3[2]}<strong>Movies</strong>{m.integrations.step3[3]}<strong
					>Episodes</strong
				>{m.integrations.step3[4]}.
			</li>
			<li>
				{m.integrations.step4}
				<div class="relative mt-1">
					<pre class="overflow-x-auto rounded-xl bg-surface-2 p-3 text-xs">{data.template}</pre>
					<button
						type="button"
						class="absolute top-1.5 right-1.5 btn-ghost min-h-9 px-3 text-xs"
						onclick={() => copy(data.template, 'template')}
					>
						{copied === 'template' ? m.integrations.copied : m.integrations.copy}
					</button>
				</div>
			</li>
		</ol>

		<form
			method="post"
			action="?/save"
			use:enhance={() =>
				async ({ update }) =>
					update({ reset: false })}
			class="mt-4 flex flex-wrap items-end gap-3 text-sm"
		>
			<label class="flex flex-col gap-1">
				{m.integrations.user}
				<input
					name="jellyfinUser"
					value={data.jellyfin.jellyfinUser}
					placeholder={m.integrations.allUsers}
					class={field}
				/>
			</label>
			<label class="flex items-center gap-2 py-1.5">
				<input name="enabled" type="checkbox" checked={data.jellyfin.enabled} />
				{m.integrations.enabled}
			</label>
			<button class="btn-ink">{m.common.save}</button>
			{#if form?.saved}<span role="status" class="text-success">{m.common.saved}.</span>{/if}
			{#if form?.error}<span role="alert" class="text-danger">{form.error}</span>{/if}
		</form>

		<h3 class="mt-7 eyebrow">{m.integrations.recent}</h3>
		{#if data.jellyfin.recent.length}
			<ul class="mt-1 text-sm">
				{#each data.jellyfin.recent as e, i (i)}
					<li class="py-0.5">
						<span class="text-muted">{dateFormat.format(new Date(e.at))}</span> · {e.label} ·
						<span class={e.result === 'unmatched' ? 'text-accent-ink' : 'text-ink'}>
							{resultText[e.result] ?? e.result}
						</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="mt-1 text-sm text-muted">
				{m.integrations.none}
			</p>
		{/if}

		<!-- Confirmed in the page: native confirm() is blocked in some browsers and webviews -->
		{#if confirming}
			{@const c = confirmations[confirming]}
			<form
				method="post"
				action="?/{confirming}"
				use:enhance={() =>
					async ({ update }) => {
						await update();
						confirming = null;
					}}
				class="mt-6 flex flex-wrap items-center gap-3 text-sm"
			>
				<p>{c.question}</p>
				<button class="btn {c.danger ? 'bg-danger text-bg' : 'btn-ink'} text-sm">{c.action}</button>
				<button type="button" class="btn-ghost text-sm" onclick={() => (confirming = null)}
					>{m.common.cancel}</button
				>
			</form>
		{:else}
			<div class="mt-6 flex gap-4 text-sm">
				<button
					type="button"
					class="min-h-11 cursor-pointer text-ink underline"
					onclick={() => (confirming = 'regenerate')}>{m.integrations.regenerate}</button
				>
				<button
					type="button"
					class="min-h-11 cursor-pointer text-danger underline"
					onclick={() => (confirming = 'remove')}>{m.common.delete}</button
				>
			</div>
		{/if}
	{/if}
</section>
