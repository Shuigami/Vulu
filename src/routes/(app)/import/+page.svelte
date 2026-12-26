<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Progress from '#lib/components/Progress.svelte';
	import { intlLocale } from '#lib/i18n/index.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();
	let sending = $state<string | null>(null);

	const sourceLabel: Record<string, string> = {
		anilist: 'AniList',
		goodreads: 'Goodreads',
		letterboxd: 'Letterboxd',
		mal: 'MyAnimeList',
		trakt: 'Trakt',
		tvtime: 'TV Time'
	};
	// Job statuses, worker errors, and the outcome of the Trakt sign-in (import/trakt callback)
	const statusText = $derived(m.imports.status);
	const errorText = $derived(m.imports.jobErrors);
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

<div class="mt-7 grid grid-cols-1 gap-4 sm:grid-cols-2">
	<form
		method="post"
		action="?/anilist"
		use:enhance={submit('anilist')}
		class="flex min-w-0 flex-col gap-3 card p-5 max-sm:p-4"
	>
		<h2 class="h2">AniList</h2>
		<p class="text-sm text-muted">{m.imports.anilistHelp}</p>
		<label class="flex flex-col gap-1.5 text-[13px] text-muted">
			{m.imports.anilistUser}
			<input name="userName" required autocomplete="off" class="field" />
		</label>
		<button disabled={sending !== null || active} class="mt-auto btn-accent">
			{m.imports.from('AniList')}
		</button>
	</form>

	<form
		method="post"
		action="?/goodreads"
		enctype="multipart/form-data"
		use:enhance={submit('goodreads')}
		class="flex min-w-0 flex-col gap-3 card p-5 max-sm:p-4"
	>
		<h2 class="h2">Goodreads</h2>
		<p class="text-sm text-muted">
			{m.imports.goodreadsHelp}
		</p>
		<label class="flex flex-col gap-1.5 text-[13px] text-muted">
			{m.imports.csvFile}
			<input
				name="file"
				type="file"
				accept=".csv,text/csv"
				required
				class="w-full min-w-0 text-sm text-ink file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3 file:py-2 file:text-ink"
			/>
		</label>
		<button disabled={sending !== null || active} class="mt-auto btn-accent">
			{m.imports.from('Goodreads')}
		</button>
	</form>

	<form
		method="post"
		action="?/letterboxd"
		enctype="multipart/form-data"
		use:enhance={submit('letterboxd')}
		class="flex min-w-0 flex-col gap-3 card p-5 max-sm:p-4"
	>
		<h2 class="h2">Letterboxd</h2>
		<p class="text-sm text-muted">
			{m.imports.letterboxdHelp}
		</p>
		<label class="flex flex-col gap-1.5 text-[13px] text-muted">
			{m.imports.exportFile}
			<input
				name="file"
				type="file"
				accept=".zip,.csv"
				multiple
				required
				class="w-full min-w-0 text-sm text-ink file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3 file:py-2 file:text-ink"
			/>
		</label>
		<button disabled={sending !== null || active} class="mt-auto btn-accent">
			{m.imports.from('Letterboxd')}
		</button>
	</form>

	<form
		method="post"
		action="?/tvtime"
		enctype="multipart/form-data"
		use:enhance={submit('tvtime')}
		class="flex min-w-0 flex-col gap-3 card p-5 max-sm:p-4"
	>
		<h2 class="h2">TV Time</h2>
		<p class="text-sm text-muted">
			{m.imports.tvtimeHelp}
		</p>
		<label class="flex flex-col gap-1.5 text-[13px] text-muted">
			{m.imports.exportFile}
			<input
				name="file"
				type="file"
				accept=".zip,.csv"
				multiple
				required
				class="w-full min-w-0 text-sm text-ink file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3 file:py-2 file:text-ink"
			/>
		</label>
		<button disabled={sending !== null || active} class="mt-auto btn-accent">
			{m.imports.from('TV Time')}
		</button>
	</form>

	<form
		method="post"
		action="?/mal"
		enctype="multipart/form-data"
		use:enhance={submit('mal')}
		class="flex min-w-0 flex-col gap-3 card p-5 max-sm:p-4"
	>
		<h2 class="h2">MyAnimeList</h2>
		<p class="text-sm text-muted">
			{m.imports.malHelp}
		</p>
		<label class="flex flex-col gap-1.5 text-[13px] text-muted">
			{m.imports.exportFile}
			<input
				name="file"
				type="file"
				accept=".xml,.gz,.xml.gz"
				required
				class="w-full min-w-0 text-sm text-ink file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface-2 file:px-3 file:py-2 file:text-ink"
			/>
		</label>
		<button disabled={sending !== null || active} class="mt-auto btn-accent">
			{m.imports.from('MyAnimeList')}
		</button>
	</form>

	<div class="flex min-w-0 flex-col gap-3 card p-5 max-sm:p-4">
		<h2 class="h2">Trakt</h2>
		<p class="text-sm text-muted">{m.imports.traktHelp}</p>
		{#if data.traktEnabled}
			<form
				method="post"
				action="?/trakt"
				use:enhance={submit('trakt')}
				class="flex flex-col gap-3"
			>
				<label class="flex flex-col gap-1.5 text-[13px] text-muted">
					{m.imports.traktUser}
					<input name="userName" required autocomplete="off" class="field" />
				</label>
				<button disabled={sending !== null || active} class="btn-accent">
					{m.imports.from('Trakt')}
				</button>
			</form>
			<!-- No enhance: the action redirects to trakt.tv -->
			<form method="post" action="?/traktConnect" class="mt-auto flex flex-col gap-2">
				<p class="text-sm text-muted">{m.imports.traktPrivate}</p>
				<button disabled={sending !== null || active} class="btn">{m.imports.traktConnect}</button>
			</form>
		{:else}
			<p class="text-sm text-accent-ink">{m.imports.notHere}</p>
		{/if}
	</div>
</div>

{#if data.jobs.length}
	<h2 class="mt-10 h2">{m.imports.recent}</h2>
	<ul class="mt-3 divide-y divide-line">
		{#each data.jobs as job (job.id)}
			<li class="py-3 text-sm">
				<p>
					<span class="font-medium">{sourceLabel[job.source] ?? job.source}</span>
					· {dateFormat.format(new Date(job.createdAt))} · {statusText[job.status] ?? job.status}
				</p>
				{#if job.status === 'running' && job.stats.anime && !job.stats.total}
					<div class="mt-2 flex max-w-md items-center gap-3">
						<div class="flex-1">
							<Progress
								value={job.stats.anime.done}
								max={job.stats.anime.total}
								label={m.imports.animeMatched}
							/>
						</div>
						<span class="text-[13px] text-muted tabular-nums">
							{m.imports.animeCount(job.stats.anime.done, job.stats.anime.total)}
						</span>
					</div>
				{:else if job.status === 'running' && job.stats.total}
					{@const done =
						(job.stats.imported ?? 0) + (job.stats.kept ?? 0) + (job.stats.unmatched ?? 0)}
					<div class="mt-2 flex max-w-md items-center gap-3">
						<div class="flex-1">
							<Progress value={done} max={job.stats.total} label={m.imports.progress} />
						</div>
						<span class="text-[13px] text-muted tabular-nums">{done} / {job.stats.total}</span>
					</div>
				{:else if job.status === 'done'}
					<p class="text-muted">
						{m.imports.summary(
							job.stats.imported ?? 0,
							job.stats.kept ?? 0,
							job.stats.unmatched ?? 0,
							job.stats.total ?? 0
						)}
					</p>
				{:else if job.status === 'failed'}
					<p class="text-danger">
						{errorText[job.error ?? ''] ?? m.imports.failed}
					</p>
				{/if}
				{#if job.unmatched.length}
					<details class="mt-1">
						<summary class="cursor-pointer text-muted">
							{m.imports.unmatched(job.unmatched.length)}
						</summary>
						<ul class="mt-1 ml-4 list-disc">
							{#each job.unmatched as u, i (i)}
								<li>
									{u.label} ({m.type[u.type]}) ·
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- searchHref uses resolve() -->
									<a href={searchHref(u.label, u.type)} class="cursor-pointer text-ink underline"
										>{m.imports.search}</a
									>
								</li>
							{/each}
						</ul>
					</details>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
