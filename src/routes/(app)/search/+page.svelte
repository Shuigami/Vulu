<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { openSearch, scanUi } from '#lib/search-ui.svelte.ts';
	import { rememberSearch } from '#lib/recent-searches.svelte.ts';
	import { resolve } from '$app/paths';
	import Avatar from '#lib/components/Avatar.svelte';
	import { startBrowse } from '#lib/browse.svelte.ts';
	import Poster from '#lib/components/Poster.svelte';
	import {
		forgetEntries,
		openWorkMenu,
		workmenu,
		type MenuWork,
		type WorkChange
	} from '#lib/work-menu.svelte.ts';
	import { SvelteMap } from 'svelte/reactivity';
	import { statusName } from '#lib/i18n/index.ts';
	import { done, toastError } from '#lib/toast.svelte.ts';
	import { fade, slide } from 'svelte/transition';
	import StarRating from '#lib/components/StarRating.svelte';
	import WatchedWhen from '#lib/components/WatchedWhen.svelte';
	import { completionText, type CompletedOn } from '#lib/completion.svelte.ts';
	import { JustAdded } from '#lib/just-added.svelte.ts';
	import { motion } from '#lib/motion.ts';
	import { askRating } from '#lib/rating.svelte.ts';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import { MEDIA_TYPES } from '#lib/labels.ts';
	import { opening, startOpening } from '#lib/opening.svelte.ts';
	import { byRelevance, groupVolumes, isWellKnown, relevance } from '#lib/relevance.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { edgefade } from '#lib/edgefade.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();
	/** The results being added, with the status asked. */
	const adding = new SvelteMap<string, 'planned' | 'completed'>();
	// Added without leaving the results: what was added or changed here, by result
	let mine = $state<Record<string, WorkChange>>({});
	/** Marked as seen here: rated and dated under their row. */
	let seen = $state<Record<string, JustAdded>>({});
	const stateOf = (r: { key: string; id: number | null }) =>
		mine[r.key] ??
		(r.id && data.statuses[r.id] ? { mediaId: r.id, status: data.statuses[r.id] } : null);
	async function add(key: string, work: MenuWork, status: 'planned' | 'completed') {
		adding.set(key, status);
		try {
			const res = await fetch(resolve('entry'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				// Nothing is asked on the way: the date assumed shows, to be corrected
				body: JSON.stringify({ ...work, status, guessWhen: status === 'completed' })
			});
			if (!res.ok) throw new Error(`entry: ${res.status}`);
			const { mediaId, score, date } = (await res.json()) as {
				mediaId: number;
				score: number | null;
				date?: CompletedOn;
			};
			forgetEntries();
			mine[key] = { mediaId, status };
			if (status === 'completed') {
				seen[key] = new JustAdded({ mediaId, type: work.type }, date ?? null);
				// The stars are right here: asked on the next page, if still not rated by then
				askRating(
					{ mediaId, title: work.title, type: work.type, posterUrl: work.posterUrl },
					score,
					{
						later: true
					}
				);
			}
			done();
		} catch {
			toastError(m.search.importFailed);
		}
		adding.delete(key);
	}
	// Opening a result remembers them all, in their order: the media page swipes along them
	// A series grouped into one row (#137): its volumes, in order, from the one opened
	const browseFrom = (index: number) => {
		const r = results[index];
		const row = r.group.length > 1 ? r.group : results;
		startBrowse(
			row.map((x) => ({ ...x, mediaId: x.id ?? null })),
			r.group.length > 1
				? Math.max(
						0,
						r.group.findIndex((x) => x.key === r.key)
					)
				: index
		);
	};

	// Opened without a query (the app's "Search" shortcut, #126): straight into the search box
	onMount(() => {
		if (!data.q) openSearch();
	});
	// Every search run is offered again by the empty search boxes (#128)
	$effect(() => {
		if (data.q) rememberSearch(data.q, data.type ?? null);
	});

	const filterHref = (type?: string) =>
		`${resolve('search')}?${new URLSearchParams({ q: data.q, ...(type && { type }) })}`;
	// Actions keep the query in the URL: a bare `?/name` drops it, and a failure would then show
	// an empty search instead of its error
	const actionUrl = (name: string) =>
		`?${new URLSearchParams({ q: data.q, ...(data.type && { type: data.type }) })}&/${name}`;
	// Provider results stream in per type, below the catalogue ones. Each batch is added in arrival
	// order (most relevant first within it), so what is on screen never moves.
	type Part = Awaited<NonNullable<typeof data.remote>[number]>;
	// Books answer twice: the full answer takes the quick one's place, unless it failed.
	let parts = $state<Part[]>([]);
	let answered = $state(0);
	$effect(() => {
		const pending = data.remote;
		parts = [];
		answered = 0;
		for (const p of pending ?? [])
			p.then((part) => {
				if (data.remote !== pending) return;
				answered++;
				const at = parts.findIndex((x) => x.type === part.type);
				if (at < 0) parts.push(part);
				else if (!part.quick) {
					if (part.failed) parts[at].failed = true;
					else parts[at] = part;
				}
			});
	});
	const searching = $derived(!!data.remote && answered < data.remote.length);
	// Open Library is often too slow: on "Tous", missing books alone are not worth a warning
	const failed = $derived(
		parts.some((p) => p.failed && (p.type !== 'book' || data.type === 'book'))
	);
	// Titles starting with the query come first: catalogue, then providers' well-known works, then
	// their obscure namesakes. Weak matches go to the bottom, so a stray title never sits above the
	// work searched for; a new batch only pushes obscure and weak matches down.
	const local = $derived(
		byRelevance(
			data.q,
			data.local.map((m) => ({ ...m, provider: null, externalId: null, key: `local:${m.id}` }))
		)
	);
	const remote = $derived(
		parts.flatMap((p) =>
			byRelevance(
				data.q,
				p.results.map((r) => ({ ...r, id: null, key: `${r.provider}:${r.externalId}` }))
			)
		)
	);
	const strong = (r: { title: string }) => relevance(data.q, r.title) >= 2;
	// The volumes of a book series (Open Library lists each one) take a single row (#121)
	const results = $derived(
		groupVolumes([
			...local.filter(strong),
			...remote.filter((r) => strong(r) && isWellKnown(r)),
			...remote.filter((r) => strong(r) && !isWellKnown(r)),
			...remote.filter((r) => !strong(r)),
			...local.filter((r) => !strong(r))
		])
	);
	// Per-type counts, only meaningful on "Tous" (a type filter searches that type alone)
	const count = (type?: string) =>
		data.type ? null : type ? results.filter((r) => r.type === type).length : results.length;
</script>

<svelte:head
	><title>{data.q ? `${data.q} · ${m.common.search}` : m.common.search} · Vulu</title></svelte:head
>

<div class="mx-auto flex max-w-3xl flex-col gap-7">
	{#if !data.q}
		<h1 class="sr-only">{m.common.search}</h1>
		<p class="text-muted">{m.search.hint}</p>
	{:else}
		<div class="flex flex-col gap-4">
			<h1
				class="font-display text-2xl leading-tight font-extrabold tracking-tight break-words sm:text-[40px]"
			>
				<span class="text-muted">{m.search.resultsFor}</span>
				<span class="text-accent-ink">{m.search.quoted(data.q)}</span>
			</h1>
			<!-- eslint-disable svelte/no-navigation-without-resolve -- filterHref() builds on resolve() -->
			<nav class="scroll-row" aria-label={m.library.byType} use:edgefade>
				{#each [undefined, ...MEDIA_TYPES] as type (type ?? 'all')}
					<!-- Empty types hide once every provider answered (before, chips would jump) -->
					{#if searching || count(type) !== 0 || data.type === type}<a
							href={filterHref(data.type === type ? undefined : type)}
							class={data.type === type ? 'chip-on' : 'chip'}
							aria-current={data.type === type ? 'page' : undefined}
						>
							{type ? m.typePlural[type] : m.library.all}
							{#if count(type) !== null}<span class="font-medium tabular-nums opacity-60"
									>{count(type)}</span
								>{/if}
						</a>{/if}
				{/each}
			</nav>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>

		{#if form?.importError}<p role="alert" class="text-sm text-danger">{form.importError}</p>{/if}

		{#if data.members.length}
			<section aria-labelledby="members" class="flex flex-col gap-2">
				<h2 id="members" class="eyebrow">{m.search.members}</h2>
				<ul class="flex flex-wrap gap-2">
					{#each data.members as u (u.id)}
						<li>
							<a
								href={resolve('/(app)/u/[username]', { username: u.username })}
								class="flex items-center gap-2.5 card rounded-full py-1.5 pr-4 pl-1.5 text-sm text-ink no-underline hover:border-muted"
							>
								<Avatar src={u.avatarUrl} name={u.displayName || u.username} class="size-8" />
								<span class="font-semibold">{u.displayName || u.username}</span>
								<span class="text-muted">@{u.username}</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}

		<section aria-labelledby="results" class="flex flex-col gap-2">
			<h2 id="results" class="sr-only">{m.search.works}</h2>
			{#if results.length}
				<ul class="flex flex-col gap-2">
					{#each results as r, index (r.key)}
						{@const state = stateOf(r)}
						{@const just = state?.status === 'completed' ? seen[r.key] : undefined}
						{@const work = {
							mediaId: state?.mediaId ?? r.id,
							type: r.type,
							title: r.title,
							posterUrl: r.posterUrl,
							provider: r.provider ?? undefined,
							externalId: r.externalId ?? undefined
						}}
						<!-- The title's ::after covers the card, so the whole card opens the work -->
						<li
							aria-busy={adding.has(r.key)}
							class="{adding.has(r.key)
								? 'animate-pulse border-accent'
								: ''} relative flex flex-wrap items-center gap-x-3 card rounded-[14px] py-2.5 pr-3.5 pl-2.5 hover:border-muted sm:gap-x-4"
							use:workmenu={{
								work,
								onchange: (c) => (mine[r.key] = c),
								// The stretched title is a button for provider results: only the buttons keep their press
								ignore: '[data-no-longpress]'
							}}
						>
							<Poster src={r.posterUrl} title={r.title} type={r.type} class="w-13 rounded-lg" />
							<div class="min-w-0 flex-1">
								{#if work.mediaId}
									<a
										href={resolve('/(app)/media/[id]', { id: String(work.mediaId) })}
										onclick={() => browseFrom(index)}
										class="text-base font-semibold text-ink no-underline after:absolute after:inset-0 after:z-10 after:rounded-[14px] hover:underline"
										>{r.title}</a
									>
								{:else}
									<!-- Not in the catalogue yet: imported without adding, then opened -->
									<form
										method="post"
										action={actionUrl('open')}
										use:enhance={() => {
											browseFrom(index);
											const stillHere = startOpening();
											return async ({ update }) => {
												// Gone elsewhere meanwhile: the work stays imported, the page stays (#148)
												if (!stillHere()) return;
												await update();
												opening.active = false;
											};
										}}
									>
										<input type="hidden" name="type" value={r.type} />
										<input type="hidden" name="provider" value={r.provider} />
										<input type="hidden" name="externalId" value={r.externalId} />
										<button
											data-stretched
											class="cursor-pointer text-left text-base font-semibold text-ink after:absolute after:inset-0 after:z-10 after:rounded-[14px] hover:underline"
											>{r.title}</button
										>
									</form>
								{/if}
								<p class="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
									<TypeTag type={r.type} />{r.year ?? ''}{#if r.volumes > 1}<span
											>{m.search.volumes(r.volumes)}</span
										>{:else if r.series}<span
											>{m.books.inSeries(r.series.name, r.series.number)}</span
										>{/if}{#if r.authors?.length}<span class="truncate">{r.authors[0]}</span>{/if}
								</p>
							</div>
							{#if state?.status}
								<!-- In the library: its status, which a tap changes -->
								<button
									type="button"
									data-no-longpress
									class="relative z-20 flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3.5 text-sm font-semibold text-ink hover:border-muted"
									aria-haspopup="dialog"
									aria-label={m.home.changeStatus(r.title)}
									onclick={(ev) =>
										openWorkMenu(
											work,
											ev.currentTarget.closest('li')!,
											ev.detail === 0 ? 'keyboard' : 'mouse',
											(c) => (mine[r.key] = c)
										)}
									><span class="text-success" aria-hidden="true">✓</span>{statusName(
										m,
										state.status,
										r.type
									)}</button
								>
							{:else}
								<form
									method="post"
									class="relative z-20 flex gap-1.5"
									data-no-longpress
									action={actionUrl(r.id ? 'add' : 'import')}
									use:enhance={({ cancel, submitter }) => {
										// Signed out: the action sends to the sign-in page
										if (!data.user) return;
										cancel();
										const seen = (submitter as HTMLButtonElement | null)?.value === 'completed';
										void add(r.key, work, seen ? 'completed' : 'planned');
									}}
								>
									{#if r.id}
										<input type="hidden" name="mediaId" value={r.id} />
									{:else}
										<input type="hidden" name="type" value={r.type} />
										<input type="hidden" name="provider" value={r.provider} />
										<input type="hidden" name="externalId" value={r.externalId} />
									{/if}
									{#each ['planned', 'completed'] as const as status (status)}
										{@const name = statusName(m, status, r.type)}
										<button
											name="status"
											value={status}
											disabled={adding.has(r.key)}
											aria-label={m.search.addAs(r.title, name)}
											title={name}
											class="btn-ghost size-11 rounded-full px-0"
											><svg
												aria-hidden="true"
												class={adding.get(r.key) === status ? 'animate-spin' : ''}
												width="20"
												height="20"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												stroke-width="2.2"
												stroke-linecap="round"
												stroke-linejoin="round"
												><path
													d={adding.get(r.key) === status
														? 'M12 3a9 9 0 1 0 9 9'
														: status === 'planned'
															? 'M7 4h10v16l-5-4-5 4z'
															: 'm5 12.5 4.5 4.5L19 7.5'}
												></path></svg
											>{#if adding.get(r.key) === status}<span class="sr-only"
													>{m.quickAdd.adding}</span
												>{/if}</button
										>
									{/each}
								</form>
							{/if}
							{#if just}
								<!-- Just marked as seen: its rating, and the date assumed for a moment -->
								<div
									class="relative z-20 mt-2.5 flex w-full cursor-default flex-col gap-1 border-t border-line pt-2 pl-1.5"
									data-no-longpress
									transition:slide={{ duration: motion(200) }}
								>
									<div class="flex min-h-11 items-center justify-between gap-3">
										<span class="text-sm text-muted">{m.quickAdd.myRating}</span>
										<StarRating rated={just.rated} onrate={just.rate} size={28} />
									</div>
									<div class="grid min-h-11 grid-cols-1 items-center">
										{#if just.asking && just.completed}
											<WatchedWhen
												type={r.type}
												choice={just.completed.completedOn ? 'today' : 'unknown'}
												busy={just.busy}
												restart={just.rated}
												onpick={just.setWhen}
												onother={just.otherWhen}
												onleave={() => (just.asking = false)}
												class="col-start-1 row-start-1"
											/>
										{:else if just.completed}
											<button
												type="button"
												class="col-start-1 row-start-1 min-h-11 cursor-pointer text-left text-sm text-muted hover:text-ink"
												in:fade={{ delay: motion(150), duration: motion(250) }}
												onclick={just.otherWhen}
												>{completionText(
													just.completed,
													r.type === 'manga' || r.type === 'book',
													i18n.locale
												)}</button
											>
										{/if}
									</div>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			{#if searching}
				<p class="text-sm text-muted" aria-live="polite">{m.search.providers}</p>
			{/if}
			{#if !searching && failed}
				<p class="flex flex-wrap items-center gap-3 text-sm text-accent-ink">
					{m.search.failed}
					<button type="button" class="btn-ghost" onclick={() => invalidateAll()}
						>{m.search.retry}</button
					>
				</p>
			{/if}
			{#if !searching && !results.length}
				<!-- Nothing: what to try next -->
				<div class="flex flex-col items-start gap-3 card p-4 sm:p-5">
					<p class="font-semibold text-ink">{m.search.none(data.q)}</p>
					<p class="text-sm text-muted">{m.search.tryOriginal}</p>
					<div class="flex flex-wrap gap-2">
						{#if data.type}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- filterHref() builds on resolve() -->
							<a href={filterHref()} class="btn-accent">{m.search.everywhere}</a>
						{/if}
						<button type="button" class="btn-ghost" onclick={openSearch}>{m.search.reword}</button>
						{#if !data.type || data.type === 'book'}
							<button type="button" class="btn-ghost" onclick={() => (scanUi.open = true)}
								>{m.search.scan}</button
							>
						{/if}
					</div>
				</div>
			{/if}
		</section>
	{/if}
</div>
