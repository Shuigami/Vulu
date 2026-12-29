<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ImportStatus from '#lib/components/ImportStatus.svelte';
	import { IMPORT_NAMES } from '#lib/labels.ts';
	import { intlLocale } from '#lib/i18n/index.ts';
	import UnmatchedRow from './UnmatchedRow.svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();
	let sending = $state<string | null>(null);
	// Unmatched rows shown per import, ten more at a time
	const shownRows = $state<Record<number, number>>({});

	const sourceLabel = IMPORT_NAMES;
	// Job statuses, worker errors, and the outcome of the Trakt sign-in (import/trakt callback)
	const statusText = $derived(m.imports.status);
	const traktText = $derived(m.imports.trakt);
	const dateFormat = $derived(
		new Intl.DateTimeFormat(intlLocale[i18n.locale], {
			dateStyle: 'medium',
			timeStyle: 'short',
			timeZone: 'Europe/Paris'
		})
	);

	// Refresh while an import is running, so its result shows up without reloading
	const active = $derived(data.jobs.some((j) => j.status === 'pending' || j.status === 'running'));
	$effect(() => {
		if (!active) return;
		const timer = setInterval(() => invalidateAll(), 2000);
		return () => clearInterval(timer);
	});

	const submit = (name: string) => () => {
		sending = name;
		return async ({ update }: { update: (opts?: { reset?: boolean }) => Promise<void> }) => {
			await update();
			sending = null;
		};
	};
	// "Where do you come from?": one source at a time, picked by a link (works without JavaScript)
	const SOURCES = ['anilist', 'goodreads', 'letterboxd', 'mal', 'trakt', 'tvtime'] as const;
	const source = $derived(SOURCES.find((s) => s === page.url.searchParams.get('from')) ?? null);
	const sourceHref = (s: string) => `${resolve('import')}?from=${s}`;
	const actionUrl = (name: string) => `?from=${source}&/${name}`;
	const accept = {
		goodreads: '.csv,text/csv',
		letterboxd: '.zip,.csv',
		mal: '.xml,.gz,.xml.gz',
		tvtime: '.zip,.csv'
	} as const;
	const searchHref = (label: string, type: string) =>
		`${resolve('search')}?${new URLSearchParams({ q: label.split(' — ')[0], type })}`;
</script>

<svelte:head><title>{m.nav.import} · Vulu</title></svelte:head>

<h1 class="sr-only">{m.startHere.import}</h1>
<p class="text-muted">{m.imports.intro}</p>

{#if form?.error}<p role="alert" class="mt-3 text-sm text-danger">{form.error}</p>{/if}
{#if data.traktResult && traktText[data.traktResult]}
	<p role="alert" class="mt-3 text-sm text-danger">{traktText[data.traktResult]}</p>
{/if}
{#if form?.started || data.traktResult === 'started'}
	<p role="status" class="mt-3 text-sm text-success">{m.imports.started}</p>
{/if}

{#if !source}
	<h2 class="mt-7 h2">{m.imports.whereFrom}</h2>
	<ul class="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
		{#each SOURCES as s (s)}
			<li>
				<!-- eslint-disable svelte/no-navigation-without-resolve -- sourceHref uses resolve() -->
				<a
					href={sourceHref(s)}
					class="flex h-full min-h-24 flex-col justify-between gap-3 card p-4 no-underline transition hover:border-accent"
				>
					<span class="font-display text-lg font-bold text-ink">{sourceLabel[s]}</span>
					<span class="text-[13px] text-muted">{m.imports.holds[s]}</span>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</li>
		{/each}
	</ul>
{:else}
	<section class="mt-6 flex max-w-xl flex-col gap-4 card p-5 max-sm:p-4">
		<div class="flex items-baseline justify-between gap-3">
			<h2 class="h2">{sourceLabel[source]}</h2>
			<a href={resolve('import')} class="text-sm">{m.imports.otherSource}</a>
		</div>
		{#if source === 'trakt' && !data.traktEnabled}
			<p class="text-sm text-accent-ink">{m.imports.notHere}</p>
		{:else}
			<ol class="flex flex-col gap-2.5 text-sm">
				{#each m.imports.steps[source] as step, i (i)}
					<li class="flex gap-3">
						<span
							class="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-[13px] font-semibold tabular-nums"
							aria-hidden="true">{i + 1}</span
						>
						<span class="pt-0.5">{step}</span>
					</li>
				{/each}
			</ol>
			{#if source === 'anilist' || source === 'trakt'}
				<form
					method="post"
					action={actionUrl(source)}
					use:enhance={submit(source)}
					class="flex flex-col gap-3"
				>
					<label class="flex flex-col gap-1.5 text-[13px] text-muted">
						{source === 'trakt' ? m.imports.traktUser : m.imports.anilistUser}
						<input
							name="userName"
							required
							autocomplete="off"
							autocapitalize="none"
							spellcheck="false"
							class="field"
						/>
					</label>
					<button disabled={sending !== null || active} class="btn-accent">
						{m.imports.from(sourceLabel[source])}
					</button>
				</form>
				{#if source === 'trakt'}
					<!-- No enhance: the action redirects to trakt.tv -->
					<form
						method="post"
						action={actionUrl('traktConnect')}
						class="flex flex-col gap-2 border-t border-line pt-4"
					>
						<p class="text-sm text-muted">{m.imports.traktPrivate}</p>
						<button disabled={sending !== null || active} class="btn"
							>{m.imports.traktConnect}</button
						>
					</form>
				{/if}
			{:else}
				<form
					method="post"
					action={actionUrl(source)}
					enctype="multipart/form-data"
					use:enhance={submit(source)}
					class="flex flex-col gap-3"
				>
					<label class="flex flex-col gap-1.5 text-[13px] text-muted">
						{source === 'goodreads' ? m.imports.csvFile : m.imports.exportFile}
						<input
							name="file"
							type="file"
							accept={accept[source]}
							multiple={source === 'letterboxd' || source === 'tvtime'}
							required
							class="w-full min-w-0 text-sm text-ink file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3 file:py-2 file:text-ink"
						/>
					</label>
					<button disabled={sending !== null || active} class="btn-accent">
						{m.imports.from(sourceLabel[source])}
					</button>
				</form>
			{/if}
		{/if}
	</section>
{/if}

{#if data.jobs.length}
	<h2 class="mt-10 h2">{m.imports.recent}</h2>
	<ul class="mt-3 divide-y divide-line">
		{#each data.jobs as job (job.id)}
			<li class="py-3 text-sm">
				<p>
					<span class="font-medium">{sourceLabel[job.source] ?? job.source}</span>
					· {dateFormat.format(new Date(job.createdAt))} · {statusText[job.status] ?? job.status}
				</p>
				<ImportStatus {job} />
				{#if job.unmatched.length}
					{@const rows = job.unmatched.filter((u) => u.id)}
					{@const old = job.unmatched.filter((u) => !u.id)}
					<details class="mt-1" open={job === data.jobs[0]}>
						<summary class="cursor-pointer py-1.5 text-muted">
							{m.imports.unmatched(job.unmatched.length)}
						</summary>
						{#if rows.length}
							<ul class="mt-2 grid grid-cols-1 gap-2.5 md:grid-cols-2">
								{#each rows.slice(0, shownRows[job.id] ?? 10) as row (row.id)}
									<UnmatchedRow job={job.id} row={{ ...row, id: row.id! }} />
								{/each}
							</ul>
							{#if rows.length > (shownRows[job.id] ?? 10)}
								<button
									type="button"
									class="mt-3 btn-ghost"
									onclick={() => (shownRows[job.id] = (shownRows[job.id] ?? 10) + 10)}
									>{m.imports.more(rows.length - (shownRows[job.id] ?? 10))}</button
								>
							{/if}
						{/if}
						{#if old.length}
							<ul class="mt-1 ml-4 list-disc">
								{#each old as u, i (i)}
									<li>
										{u.label} ({m.type[u.type]}) ·
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- searchHref uses resolve() -->
										<a href={searchHref(u.label, u.type)} class="cursor-pointer text-ink underline"
											>{m.imports.search}</a
										>
									</li>
								{/each}
							</ul>
						{/if}
					</details>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
