<script module lang="ts">
	import type { PageData } from './$types';
	type Entry = PageData['entries'][number];
	/** The pages loaded by scrolling, for Back (browser only: set by the page once shown). */
	let kept: { key: string; extra: Entry[]; loaded: number } | null = null;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import { libraryQuery, type LibraryQuery } from '#lib/library-query.ts';
	import { deserialize, enhance, type SubmitFunction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { SvelteSet } from 'svelte/reactivity';
	import { bottombar } from '#lib/bottombar.ts';
	import { startBrowse } from '#lib/browse.svelte.ts';
	import { haptic } from '#lib/haptics.ts';
	import { done, toastError } from '#lib/toast.svelte.ts';
	import { resolve } from '$app/paths';
	import SignUpPrompt from '#lib/components/SignUpPrompt.svelte';
	import { openSearch } from '#lib/search-ui.svelte.ts';
	import Poster from '#lib/components/Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import StartHere from '#lib/components/StartHere.svelte';
	import NewEpisodes from '#lib/components/NewEpisodes.svelte';
	import {
		BELL_OFF,
		ENTRY_STATUSES,
		MEDIA_TYPES,
		toScale,
		unitType,
		type EntryStatus
	} from '#lib/labels.ts';
	import { seasonLabel, seasonPosition } from '#lib/seasons.ts';
	import type { PageProps } from './$types';
	import { genreName } from '#lib/genres.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { askSeenWhen } from '#lib/seen-when.svelte.ts';
	import { remember, undoable, undoLast } from '#lib/undo.svelte.ts';
	import type { PlaceUndo } from '#lib/book-progress.ts';
	import { askRating } from '#lib/rating.svelte.ts';
	import type { EpisodeToRate } from '#lib/server/episodes.ts';
	import { statusName } from '#lib/i18n/index.ts';
	import { edgefade } from '#lib/edgefade.ts';

	const m = $derived(i18n.m);

	const typeDot = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	} as const;

	let { data }: PageProps = $props();
	// +1 from the grid updates the card in place: reloading would move it to the front (recent sort)
	let bumped = $state<Record<number, number>>({});
	let pending = $state<number | null>(null);

	// +1 from the grid or the list: shown at once, put back if the save fails. Called on submit
	// (`enhance` keeps its first argument), so a second +1 counts from the first
	const bump =
		(e: (typeof data.entries)[number], progress: number): SubmitFunction =>
		() => {
			pending = e.id;
			bumped[e.id] = progress + 1;
			return async ({ result }) => {
				pending = null;
				if (result.type === 'success') {
					haptic('success');
					remember(e, result.data?.undo as PlaceUndo | undefined);
					// The last unit finishes the work: ask for a rating (#123); otherwise the episode
					// just seen, when it has no score
					const target = {
						mediaId: e.mediaId,
						title: e.title,
						type: e.type,
						posterUrl: e.posterUrl
					};
					if (result.data?.completed) askRating(target, result.data.score as number | null);
					else if (result.data?.episode)
						askRating({ ...target, episode: result.data.episode as EpisodeToRate }, null);
				} else {
					bumped[e.id] = progress;
					toastError(m.home.progressFailed);
				}
			};
		};

	// The card goes back in place, like the +1 it takes back
	async function unbump(e: (typeof data.entries)[number]) {
		const before = await undoLast(false);
		if (before !== null) bumped[e.id] = before;
	}

	// Multi-select (#129): a tap selects instead of opening, a bar acts on the selection
	let selecting = $state(false);
	const selected = new SvelteSet<number>();
	// "Select all" covers the whole filter: the entries not loaded yet are known by id only
	let everyone = $state.raw<Pick<Entry, 'id' | 'type' | 'status'>[]>([]);
	async function selectAll(on: boolean) {
		selected.clear();
		if (!on) return;
		saving = true;
		try {
			const res = await fetch(`${resolve('library/ids')}?${filterQuery}`);
			if (!res.ok) throw new Error('ids');
			everyone = await res.json();
			for (const e of everyone) selected.add(e.id);
		} catch {
			toastError(m.library.moreFailed);
		}
		saving = false;
	}
	const toggle = (id: number) => (selected.has(id) ? selected.delete(id) : selected.add(id));
	function open(ev: MouseEvent, id: number, index: number) {
		if (!selecting) return startBrowse(entries, index);
		ev.preventDefault();
		toggle(id);
	}
	const BULK = 500;
	let bulkStatus = $state<EntryStatus>('completed');
	let bulkList = $state<number | null>(null);
	let saving = $state(false);
	async function apply(action: '?/bulkStatus' | '?/bulkList', field: Record<string, string>) {
		saving = true;
		const ids = [...selected];
		try {
			// The server takes this many at a time
			for (let i = 0; i < ids.length; i += BULK) {
				const form = new FormData();
				for (const id of ids.slice(i, i + BULK)) form.append('entryId', String(id));
				for (const [k, v] of Object.entries(field)) form.set(k, v);
				const res = await fetch(action, {
					method: 'POST',
					body: form,
					headers: { 'x-sveltekit-action': 'true' }
				});
				if (deserialize(await res.text()).type !== 'success') throw new Error(action);
			}
			done();
			selecting = false;
			selected.clear();
			await invalidateAll();
		} catch {
			toastError(m.library.bulkFailed);
		}
		saving = false;
	}
	async function applyStatus() {
		// Series finished in bulk are mostly a past being entered: ask once for all of them
		const series = [...entries, ...everyone].find(
			(e) => selected.has(e.id) && e.status !== 'completed' && ['tv', 'anime'].includes(e.type)
		);
		const when = bulkStatus === 'completed' && series ? await askSeenWhen(series.type, null) : {};
		if (when) await apply('?/bulkStatus', { status: bulkStatus, ...when });
	}
	const GRID_ICON = 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z';
	const LIST_ICON = 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01';

	type Query = LibraryQuery & { view?: 'grid' | 'list'; page?: number };
	const filters = $derived<LibraryQuery>({
		type: data.type,
		status: data.status,
		favorite: data.favorite,
		muted: data.muted,
		unrated: data.unrated,
		q: data.q,
		genre: data.genre,
		length: data.length,
		decade: data.decade,
		sort: data.sort
	});
	const filterQuery = $derived(libraryQuery(filters));
	// Filters keep the search and the sort; changing a filter goes back to page 1
	const href = ({ view, page, ...change }: Query) => {
		const parts = [libraryQuery({ ...filters, ...change })];
		if (view) parts.push(`view=${view}`);
		const at = page ?? (view ? data.page : 1);
		if (at > 1) parts.push(`page=${at}`);
		const query = parts.filter(Boolean).join('&');
		return `${resolve('library')}${query ? `?${query}` : ''}`;
	};

	// The next pages, added while scrolling. Kept over a visit to a work, so Back finds its place
	const listKey = $derived(`${filterQuery}#${data.page}`);
	let extra = $state.raw<Entry[]>([]);
	// svelte-ignore state_referenced_locally
	let loaded = $state(data.page);
	let loadingMore = $state(false);
	let shownKey: string | null = null;
	const entries = $derived.by(() => {
		const first = new Set(data.entries.map((e) => e.id));
		return [...data.entries, ...extra.filter((e) => !first.has(e.id))];
	});
	const pages = (from: number, to: number) =>
		Promise.all(
			Array.from({ length: to - from + 1 }, async (_, i) => {
				const res = await fetch(`${resolve('library/more')}?${filterQuery}&page=${from + i}`);
				if (!res.ok) throw new Error('library');
				return ((await res.json()) as { entries: Entry[] }).entries;
			})
		).then((all) => [...new Map(all.flat().map((e) => [e.id, e])).values()]);
	function keep() {
		kept = { key: listKey, extra, loaded };
	}
	$effect.pre(() => {
		const key = listKey;
		void data.entries;
		untrack(() => {
			if (shownKey === null && kept?.key === key) ({ extra, loaded } = kept);
			else if (shownKey !== key) {
				extra = [];
				loaded = data.page;
			}
			shownKey = key;
			if (loaded <= data.page) return;
			// The first page was read again (a change, Back): the others too, in place
			pages(data.page + 1, loaded)
				.then((all) => {
					if (listKey !== key) return;
					extra = all;
					keep();
				})
				.catch(() => {});
		});
	});
	async function loadMore() {
		if (loadingMore) return;
		loadingMore = true;
		const key = listKey;
		try {
			const next = await pages(loaded + 1, loaded + 1);
			if (listKey === key) {
				const known = new Set(entries.map((e) => e.id));
				extra = [...extra, ...next.filter((e) => !known.has(e.id))];
				loaded++;
				keep();
			}
		} catch {
			toastError(m.library.moreFailed);
		}
		loadingMore = false;
	}
	/** Loads as the end of the list comes near. */
	const nearEnd = (node: HTMLElement) => {
		const seen = new IntersectionObserver(([e]) => e.isIntersecting && void loadMore(), {
			rootMargin: '800px'
		});
		seen.observe(node);
		return () => seen.disconnect();
	};

	// A saved view: these very filters under a name
	const savedView = $derived(data.views.find((v) => v.query === filterQuery));
	let naming = $state(false);
	const sorts = ['updated', 'seen', 'added', 'title', 'score'] as const;
	const tab = (active: boolean) =>
		`border-b-2 px-3.5 py-2.5 text-sm no-underline ${active ? 'border-accent font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`;
	const scale = $derived(data.ratingScale);
	// Phones: search and sort fold behind a button, open while in use
	let tools = $state(false);
	const narrowed = $derived(!!(data.q || data.genre || data.length || data.decade));
	const toolsOpen = $derived(tools || narrowed || data.sort !== 'updated');
	const lengths = ['short', 'medium', 'long', 'longer'] as const;
	const select =
		'h-10 min-w-0 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-accent max-sm:flex-[1_1_40%] sm:max-w-44';
	const submitForm = (e: Event & { currentTarget: HTMLSelectElement }) =>
		e.currentTarget.form?.requestSubmit();
	const allCount = $derived(Object.values(data.counts).reduce((a, b) => a + b, 0));
</script>

<svelte:head><title>{m.nav.library} · Vulu</title></svelte:head>

{#if data.signedOut}
	<!-- Signed out (#182): what the library is for, and a way in -->
	<div class="flex flex-col gap-5">
		<h1 class="sr-only">{m.nav.library}</h1>
		<SignUpPrompt title={m.prompt.library} text={m.prompt.libraryText} />
		<div class="flex flex-wrap gap-2">
			<button type="button" class="btn-ghost" onclick={openSearch}>{m.startHere.search}</button>
			<a href="{resolve('/(app)')}#trending" class="btn-ghost">{m.startHere.trending}</a>
		</div>
	</div>
{:else}
	<div class="flex flex-col gap-7">
		<h1 class="sr-only">{m.nav.library}</h1>

		<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
		<!-- A filter that is on is taken off by a second tap -->
		<div class="flex flex-col gap-3">
			<!-- Phones: search and sort stay in sight at the end of the line, the filters scroll -->
			<div class="flex items-center gap-2">
				<div
					class="scroll-row min-w-0 flex-1 items-center justify-between max-md:mr-0! max-md:pr-0!"
					use:edgefade
				>
					{#if data.views.length}
						<nav class="flex gap-2" aria-label={m.library.views}>
							{#each data.views as v (v.name)}
								{@const on = v.query === filterQuery}
								<a
									href={on ? resolve('library') : `${resolve('library')}?${v.query}`}
									class={on ? 'chip-on' : 'chip'}
									aria-current={on ? 'page' : undefined}
									><svg
										aria-hidden="true"
										width="14"
										height="14"
										viewBox="0 0 24 24"
										fill="currentColor"
										class={on ? '' : 'text-accent-ink'}
										><path d="M7 3h10a1 1 0 0 1 1 1v17l-6-4.5L6 21V4a1 1 0 0 1 1-1z" /></svg
									>{v.name}</a
								>
							{/each}
						</nav>
					{/if}
					<nav class="flex gap-2 md:flex-wrap" aria-label={m.library.byType}>
						<a
							href={href({ type: null })}
							class={!data.type ? 'chip-on' : 'chip'}
							aria-current={!data.type ? 'page' : undefined}>{m.library.all}</a
						>
						{#each MEDIA_TYPES as t (t)}
							<a
								href={href({ type: data.type === t ? null : t })}
								class={data.type === t ? 'chip-on' : 'chip'}
								aria-current={data.type === t ? 'page' : undefined}>{m.typePlural[t]}</a
							>
						{/each}
					</nav>
					<div class="flex shrink-0 gap-2">
						<a
							href={href({ favorite: !data.favorite })}
							class={data.favorite ? 'chip-on' : 'chip'}
							aria-current={data.favorite ? 'page' : undefined}
							><svg
								aria-hidden="true"
								width="15"
								height="15"
								viewBox="0 0 24 24"
								stroke="currentColor"
								stroke-width="2"
								class={data.favorite ? 'fill-current text-anime' : 'fill-none'}
								><path
									d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"
								></path></svg
							>{m.library.favorites}</a
						>
						{#if data.unratedCount || data.unrated}
							<a
								href={href({ unrated: !data.unrated, status: null })}
								class={data.unrated ? 'chip-on' : 'chip'}
								aria-current={data.unrated ? 'page' : undefined}
								>{m.library.unrated}
								<span class="font-medium tabular-nums opacity-60">{data.unratedCount}</span></a
							>
						{/if}
						{#if data.mutedCount || data.muted}
							<a
								href={href({ muted: !data.muted })}
								class={data.muted ? 'chip-on' : 'chip'}
								aria-current={data.muted ? 'page' : undefined}
								title={m.library.notInterestedHint}
								><svg
									aria-hidden="true"
									width="15"
									height="15"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"><path d={BELL_OFF} /></svg
								>{m.library.notInterested}</a
							>
						{/if}
						<a href={resolve('history')} class="chip">{m.nav.history}</a>
					</div>
				</div>
				<button
					type="button"
					class="{toolsOpen ? 'chip-on' : 'chip'} shrink-0 px-3 md:hidden"
					aria-label={m.library.tools}
					aria-expanded={toolsOpen}
					aria-controls="library-tools"
					onclick={() => (tools = !toolsOpen)}
					><svg
						aria-hidden="true"
						width="17"
						height="17"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg
					></button
				>
			</div>
			<!-- Inset line rather than a border: the scrolling row would clip tabs overlapping it -->
			<nav
				class="scroll-row gap-1 shadow-[inset_0_-1px_0_var(--c-line)]"
				use:edgefade
				aria-label={m.library.byStatus}
			>
				<a
					href={href({ status: null })}
					class={tab(!data.status)}
					aria-current={!data.status ? 'page' : undefined}
					>{m.library.allStatuses} <span class="ml-1 text-muted tabular-nums">{allCount}</span></a
				>
				{#each ENTRY_STATUSES as s (s)}
					<a
						href={href({ status: data.status === s ? null : s })}
						class={tab(data.status === s)}
						aria-current={data.status === s ? 'page' : undefined}
						>{statusName(m, s, data.type)}
						<span class="ml-1 text-muted tabular-nums">{data.counts[s] ?? 0}</span></a
					>
				{/each}
			</nav>
			<!-- No submit button: Enter searches, the sort applies on change -->
			<form
				id="library-tools"
				method="get"
				role="search"
				class="flex-wrap items-center gap-3 {toolsOpen ? 'flex' : 'hidden md:flex'}"
				data-sveltekit-reset="false"
			>
				{#if data.type}<input type="hidden" name="type" value={data.type} />{/if}
				{#if data.status}<input type="hidden" name="status" value={data.status} />{/if}
				{#if data.favorite}<input type="hidden" name="fav" />{/if}
				{#if data.muted}<input type="hidden" name="muted" />{/if}
				{#if data.unrated}<input type="hidden" name="unrated" />{/if}
				<input
					type="search"
					name="q"
					value={data.q ?? ''}
					placeholder={m.library.search}
					aria-label={m.library.search}
					class="h-10 min-w-0 flex-[1_1_220px] rounded-xl border border-line bg-surface px-3.5 text-sm text-ink outline-none placeholder:text-muted focus:border-accent"
				/>
				{#if data.facets.genres.length || data.genre}
					<select name="genre" aria-label={m.library.genre} class={select} onchange={submitForm}>
						<option value="">{m.library.anyGenre}</option>
						{#each data.facets.genres as g (g)}
							<option value={g} selected={data.genre === g}>{genreName(g, i18n.locale)}</option>
						{/each}
					</select>
				{/if}
				<select name="length" aria-label={m.library.length} class={select} onchange={submitForm}>
					<option value="">{m.library.anyLength}</option>
					{#each lengths as l (l)}
						<option value={l} selected={data.length === l}>{m.library.lengths[l]}</option>
					{/each}
				</select>
				{#if data.facets.decades.length || data.decade}
					<select name="decade" aria-label={m.library.decade} class={select} onchange={submitForm}>
						<option value="">{m.library.anyDecade}</option>
						{#each data.facets.decades as d (d)}
							<option value={d} selected={data.decade === d}>{m.library.decades(d)}</option>
						{/each}
					</select>
				{/if}
				<label class="flex items-center gap-2 text-sm text-muted">
					{m.library.sortBy}
					<select
						name="sort"
						class="h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-accent"
						onchange={submitForm}
					>
						{#each sorts as o (o)}
							<option value={o} selected={data.sort === o}>{m.library.sorts[o]}</option>
						{/each}
					</select>
				</label>
			</form>
		</div>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->

		{#if data.entries.length}
			<div class="-mt-3 flex items-center justify-between gap-3">
				{#if selecting}
					<label class="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold">
						<input
							type="checkbox"
							class="size-4 accent-accent"
							checked={selected.size === data.total}
							disabled={saving}
							onchange={(ev) => selectAll(ev.currentTarget.checked)}
						/>{m.library.selectAll(data.total)}
					</label>
				{:else}
					<div class="flex min-w-0 items-center gap-3">
						<span class="text-sm text-muted tabular-nums">{data.total}</span>
						{#if data.unrated}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved -->
							<a
								href="{resolve('library/rate')}{data.type ? `?type=${data.type}` : ''}"
								class="btn-accent min-h-9 text-sm">{m.rateAll.start}</a
							>
						{:else}{@render viewControls()}
						{/if}
					</div>
				{/if}
				<div class="flex items-center gap-2">
					<button
						type="button"
						class="{selecting ? 'chip-on' : 'chip'} min-h-9"
						aria-pressed={selecting}
						onclick={() => {
							selecting = !selecting;
							selected.clear();
						}}>{selecting ? m.common.cancel : m.library.select}</button
					>
					<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
					<nav class="flex rounded-full border border-line p-0.5" aria-label={m.library.view}>
						{#each [['grid', GRID_ICON], ['list', LIST_ICON]] as const as [v, icon] (v)}
							<a
								href={href({ view: v })}
								data-sveltekit-reset="false"
								title={m.library[v]}
								aria-current={data.view === v ? 'page' : undefined}
								class="grid size-8 place-items-center rounded-full {data.view === v
									? 'bg-ink text-bg'
									: 'text-muted hover:text-ink'}"
								><span class="sr-only">{m.library[v]}</span><svg
									aria-hidden="true"
									width="16"
									height="16"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"><path d={icon} /></svg
								></a
							>
						{/each}
					</nav>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</div>
			</div>
			{#if data.view === 'list'}
				<ul class="-mt-3 flex flex-col divide-y divide-line">
					{#each entries as e, index (e.id)}
						{@const unit = m.unit[unitType(e.type, e.bookUnit)]}
						{@const progress = bumped[e.id] ?? e.progress}
						{@const position = seasonPosition(e.seasons, progress)}
						{@const canBump =
							!!unit && e.status === 'in_progress' && (!e.totalUnits || progress < e.totalUnits)}
						<li class="flex items-center gap-3 py-2.5">
							{#if selecting}
								<input
									type="checkbox"
									class="size-5 shrink-0 accent-accent"
									aria-label={m.library.selectWork(e.title)}
									checked={selected.has(e.id)}
									onchange={() => toggle(e.id)}
								/>
							{/if}
							<a
								href={resolve('/(app)/media/[id]', { id: String(e.mediaId) })}
								class="group flex min-w-0 flex-1 items-center gap-3 text-ink no-underline"
								onclick={(ev) => open(ev, e.id, index)}
								use:workmenu={{ work: workOf(e), disabled: selecting }}
							>
								<Poster
									src={e.posterUrl}
									title={e.title}
									type={e.type}
									class="w-11 shrink-0 rounded-md"
								/>
								<span class="flex min-w-0 flex-1 flex-col gap-0.5">
									<span class="flex min-w-0 items-center gap-2">
										<!-- Two lines on phones, so long titles stay readable -->
										<span class="line-clamp-2 font-semibold group-hover:underline sm:line-clamp-1"
											>{e.title}</span
										>
										{#if e.status === 'in_progress'}<NewEpisodes
												count={e.aired - progress}
												next={e.nextSeason}
											/>{/if}
									</span>
									<span class="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
										<span class="size-2 shrink-0 rounded-full {typeDot[e.type]}" aria-hidden="true"
										></span>
										<span class="truncate"
											>{[
												m.type[e.type],
												statusName(m, e.status, e.type),
												position && progress
													? seasonLabel(position, m.home.ep)
													: unit && progress
														? `${progress}${e.totalUnits ? `/${e.totalUnits}` : ''} ${unit}`
														: null
											]
												.filter(Boolean)
												.join(' · ')}</span
										>
									</span>
								</span>
								<span
									class="hidden w-40 shrink-0 text-right text-[13px] text-muted md:block"
									title={m.library.lastActivity(e.activity)}>{e.activity}</span
								>
								<span class="w-10 shrink-0 text-right text-sm text-muted tabular-nums"
									>{e.score !== null ? `★ ${toScale(e.score, scale)}` : ''}</span
								>
							</a>
							{#if undoable(e.id) && !selecting}{@render undoButton(e)}{/if}
							<div class="w-14 shrink-0">
								{#if canBump && !selecting}
									<form
										method="post"
										action="?/increment"
										use:enhance={(input) => bump(e, progress)(input)}
									>
										<input type="hidden" name="entryId" value={e.id} />
										<button
											disabled={pending === e.id}
											aria-busy={pending === e.id}
											aria-label={m.library.plusOne(e.title)}
											class="btn-accent min-h-9 w-full rounded-lg px-3 text-sm">+1</button
										>
									</form>
								{/if}
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<ul
					class="grid [grid-template-columns:repeat(auto-fill,minmax(100px,1fr))] gap-x-3 gap-y-5 sm:[grid-template-columns:repeat(auto-fill,minmax(140px,1fr))] sm:gap-x-5 sm:gap-y-7"
				>
					{#each entries as e, index (e.id)}
						{@const unit = m.unit[unitType(e.type, e.bookUnit)]}
						{@const progress = bumped[e.id] ?? e.progress}
						{@const position = seasonPosition(e.seasons, progress)}
						{@const bar = position
							? position.seen / position.count
							: e.totalUnits && progress / e.totalUnits}
						{@const canBump =
							!!unit && e.status === 'in_progress' && (!e.totalUnits || progress < e.totalUnits)}
						<li class="relative">
							<a
								href={resolve('/(app)/media/[id]', { id: String(e.mediaId) })}
								class="group flex flex-col gap-2.5 text-ink no-underline"
								onclick={(ev) => open(ev, e.id, index)}
								use:workmenu={{ work: workOf(e), disabled: selecting }}
								aria-current={selecting && selected.has(e.id) ? 'true' : undefined}
							>
								<div
									class="relative overflow-hidden rounded-xl tile-frame {selecting &&
									selected.has(e.id)
										? 'outline-3 outline-offset-2 outline-accent'
										: ''}"
								>
									{#if selecting}
										<span
											class="absolute right-2 bottom-2 z-10 grid size-7 place-items-center rounded-full border-2 border-white shadow {selected.has(
												e.id
											)
												? 'bg-accent text-on-accent'
												: 'bg-black/40 text-transparent'}"
											aria-hidden="true"
											><svg
												width="14"
												height="14"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												stroke-width="3"
												stroke-linecap="round"
												stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
											></span
										>
									{/if}
									<Poster src={e.posterUrl} title={e.title} type={e.type} class="w-full" />
									<!-- One badge to keep small posters visible: the type is the dot's colour -->
									<span
										class="absolute top-2 left-2 flex {e.isFavorite || e.notInterested
											? 'max-w-[calc(100%-2.75rem)]'
											: 'max-w-[calc(100%-1rem)]'} items-center gap-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white sm:text-xs"
										title={m.type[e.type]}
										><span class="size-2 shrink-0 rounded-full {typeDot[e.type]}" aria-hidden="true"
										></span><span class="sr-only">{m.type[e.type]} ·</span><span class="truncate"
											>{statusName(m, e.status, e.type)}</span
										></span
									>
									{#if e.notInterested}
										<span
											class="absolute top-2 grid size-6 place-items-center rounded-full bg-black/75 text-white {e.isFavorite
												? 'right-9'
												: 'right-2'}"
											title={m.library.notInterested}
											><svg
												width="14"
												height="14"
												viewBox="0 0 24 24"
												fill="none"
												stroke="currentColor"
												stroke-width="2"
												stroke-linecap="round"
												stroke-linejoin="round"
												role="img"
												aria-label={m.library.notInterested}><path d={BELL_OFF} /></svg
											></span
										>
									{/if}
									{#if e.isFavorite}
										<span
											class="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-black/75 text-[#f59ac0]"
											title={m.library.favorite}
											><svg
												width="15"
												height="15"
												viewBox="0 0 24 24"
												fill="currentColor"
												role="img"
												aria-label={m.library.favorite}
												><path
													d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"
												></path></svg
											></span
										>
									{/if}
									{#if e.status === 'in_progress'}
										<NewEpisodes
											count={e.aired - progress}
											next={e.nextSeason}
											class="absolute top-9 left-2"
										/>
									{/if}
									{#if unit && bar && e.status !== 'completed'}
										<span class="absolute inset-x-0 bottom-0 h-1 bg-black/50">
											<span
												class="block h-full bg-accent"
												style:width="{Math.min(100, Math.round(bar * 100))}%"
											></span>
										</span>
									{/if}
								</div>
								<div>
									<p class="leading-snug font-semibold group-hover:underline">{e.title}</p>
									<!-- Series: the season being watched ("S3 · Ép. 5/12"), not the whole show -->
									<p class="mt-0.5 text-[13px] text-muted">
										{[
											position && progress
												? seasonLabel(position, m.home.ep)
												: unit && progress
													? `${progress}${e.totalUnits ? `/${e.totalUnits}` : ''} ${unit}`
													: e.year,
											e.score !== null && `★ ${toScale(e.score, scale)}`
										]
											.filter(Boolean)
											.join(' · ')}
									</p>
								</div>
							</a>
							{#if !selecting && (canBump || undoable(e.id))}
								<!-- Same box as the poster (full width, 2:3), so the button sits on its corner -->
								<div class="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]">
									{#if undoable(e.id)}
										<div class="pointer-events-auto absolute bottom-3 left-2">
											{@render undoButton(e)}
										</div>
									{/if}
									{#if canBump}
										<form
											method="post"
											action="?/increment"
											class="pointer-events-auto absolute right-2 bottom-3"
											use:enhance={(input) => bump(e, progress)(input)}
										>
											<input type="hidden" name="entryId" value={e.id} />
											<button
												disabled={pending === e.id}
												aria-busy={pending === e.id}
												aria-label={m.library.plusOne(e.title)}
												class="btn-accent min-h-9 rounded-lg px-3 text-sm shadow-lg">+1</button
											>
										</form>{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			{#if data.page > 1 || loaded < data.pages}
				<!-- Loaded while scrolling; plain links before the page is hydrated -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
				<nav class="flex items-center justify-center gap-4 text-sm" aria-label={m.library.pages}>
					{#if data.page > 1}
						<a href={href({ page: data.page - 1 })} class="btn-ghost" rel="prev">{m.library.prev}</a
						>
					{/if}
					{#if loaded < data.pages}
						{#key `${listKey}/${loaded}`}
							<a
								href={href({ page: loaded + 1 })}
								class="btn-ghost"
								rel="next"
								aria-busy={loadingMore}
								{@attach nearEnd}
								onclick={(e) => {
									e.preventDefault();
									void loadMore();
								}}>{loadingMore ? m.library.loadingMore : m.library.more}</a
							>
						{/key}
					{/if}
				</nav>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/if}
		{:else if data.unrated && !narrowed && !data.status}
			<p class="text-muted">{m.rateAll.nothing}</p>
		{:else if narrowed || data.type || data.status || data.favorite || data.muted || data.unrated || data.page > 1}
			<p class="text-muted">{m.library.noMatch}</p>
			<div class="-mt-4">{@render viewControls()}</div>
		{:else}
			<StartHere title={m.library.empty} />
		{/if}
	</div>
{/if}

{#if selecting}
	<!-- Multi-select (#129): above the tab bar on phones, floating at the bottom on wide screens -->
	<div
		use:bottombar
		role="toolbar"
		aria-label={m.library.selected(selected.size)}
		class="fixed inset-x-0 bottom-(--nav-h) z-30 flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-line bg-surface/95 px-4 pt-3 pb-[calc(0.75rem+var(--nav-pad))] backdrop-blur transition-[bottom] md:inset-x-auto md:bottom-6 md:left-1/2 md:-translate-x-1/2 md:rounded-2xl md:border md:pb-3 md:shadow-lg"
	>
		<p class="text-sm font-semibold tabular-nums" aria-live="polite">
			{m.library.selected(selected.size)}
		</p>
		<div class="flex items-center gap-2">
			<select
				bind:value={bulkStatus}
				aria-label={m.library.setStatus}
				class="h-10 rounded-xl border border-line bg-surface px-2.5 text-sm"
			>
				{#each ENTRY_STATUSES as st (st)}
					<option value={st}>{statusName(m, st, data.type)}</option>
				{/each}
			</select>
			<button
				type="button"
				class="btn-ink min-h-10 text-sm"
				disabled={!selected.size || saving}
				onclick={applyStatus}>{m.library.apply}</button
			>
		</div>
		{#if data.lists.length}
			<div class="flex items-center gap-2">
				<select
					bind:value={bulkList}
					aria-label={m.library.addToList}
					class="h-10 max-w-44 rounded-xl border border-line bg-surface px-2.5 text-sm"
				>
					<option value={null} disabled>{m.library.addToList}</option>
					{#each data.lists as l (l.id)}
						<option value={l.id}>{l.name}</option>
					{/each}
				</select>
				<button
					type="button"
					class="btn-ghost min-h-10 text-sm"
					disabled={!selected.size || bulkList === null || saving}
					onclick={() => apply('?/bulkList', { listId: String(bulkList) })}
					>{m.library.apply}</button
				>
			</div>
		{/if}
	</div>
{/if}

{#if naming}
	<Sheet title={m.library.saveView} onclose={() => (naming = false)}>
		{#snippet children(close)}
			<form
				method="post"
				action="?/saveView"
				class="mt-3 flex flex-col gap-3"
				use:enhance={() =>
					async ({ result, update }) => {
						if (result.type !== 'success') return toastError(m.library.viewFailed);
						done();
						close();
						await update();
					}}
			>
				<input type="hidden" name="query" value={filterQuery} />
				<p class="text-sm text-muted">{m.library.saveViewHint}</p>
				<!-- The sheet is only this field -->
				<!-- svelte-ignore a11y_autofocus -->
				<input
					name="name"
					required
					autofocus
					maxlength="30"
					placeholder={m.library.viewName}
					aria-label={m.library.viewName}
					class="h-11 rounded-xl border border-line bg-surface px-3.5 text-base text-ink outline-none placeholder:text-muted focus:border-accent"
				/>
				<button class="btn-accent">{m.library.saveViewAction}</button>
			</form>
		{/snippet}
	</Sheet>
{/if}

{#snippet viewControls()}
	{#if savedView}
		<form method="post" action="?/deleteView" use:enhance>
			<input type="hidden" name="name" value={savedView.name} />
			<button
				class="cursor-pointer text-sm font-semibold text-muted hover:text-ink"
				aria-label={m.library.deleteViewNamed(savedView.name)}>{m.library.deleteView}</button
			>
		</form>
	{:else if filterQuery}
		<button
			type="button"
			class="cursor-pointer truncate text-sm font-semibold text-accent-ink hover:underline"
			onclick={() => (naming = true)}>{m.library.saveView}</button
		>
	{/if}
{/snippet}

{#snippet undoButton(e: (typeof data.entries)[number])}
	<button
		type="button"
		class="grid size-9 cursor-pointer place-items-center rounded-lg bg-ink text-bg shadow-lg"
		title={m.common.undo}
		aria-label={m.home.undoLabel(e.title)}
		onclick={() => unbump(e)}
		><svg
			aria-hidden="true"
			width="17"
			height="17"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2.2"
			stroke-linecap="round"
			stroke-linejoin="round"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" /></svg
		></button
	>
{/snippet}
