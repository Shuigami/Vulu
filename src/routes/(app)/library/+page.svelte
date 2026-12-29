<script lang="ts">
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
	const toggle = (id: number) => (selected.has(id) ? selected.delete(id) : selected.add(id));
	function open(ev: MouseEvent, id: number, index: number) {
		if (!selecting) return startBrowse(data.entries, index);
		ev.preventDefault();
		toggle(id);
	}
	let bulkStatus = $state<EntryStatus>('completed');
	let bulkList = $state<number | null>(null);
	let saving = $state(false);
	async function apply(action: '?/bulkStatus' | '?/bulkList', field: Record<string, string>) {
		saving = true;
		const form = new FormData();
		for (const id of selected) form.append('entryId', String(id));
		for (const [k, v] of Object.entries(field)) form.set(k, v);
		try {
			const res = await fetch(action, {
				method: 'POST',
				body: form,
				headers: { 'x-sveltekit-action': 'true' }
			});
			if (deserialize(await res.text()).type !== 'success') throw new Error(action);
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
		const series = data.entries.find(
			(e) => selected.has(e.id) && e.status !== 'completed' && ['tv', 'anime'].includes(e.type)
		);
		const when = bulkStatus === 'completed' && series ? await askSeenWhen(series.type, null) : {};
		if (when) await apply('?/bulkStatus', { status: bulkStatus, ...when });
	}
	const GRID_ICON = 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z';
	const LIST_ICON = 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01';

	type Query = {
		type?: string | null;
		status?: string | null;
		favorite?: boolean;
		muted?: boolean;
		view?: 'grid' | 'list';
		page?: number;
	};
	// Filters keep the search and the sort; changing a filter goes back to page 1
	const href = (change: Query) => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read once, not state
		const params = new URLSearchParams();
		const type = 'type' in change ? change.type : data.type;
		const status = 'status' in change ? change.status : data.status;
		const favorite = 'favorite' in change ? change.favorite : data.favorite;
		const muted = 'muted' in change ? change.muted : data.muted;
		if (type) params.set('type', type);
		if (status) params.set('status', status);
		if (favorite) params.set('fav', '');
		if (muted) params.set('muted', '');
		if (data.q) params.set('q', data.q);
		if (data.genre) params.set('genre', data.genre);
		if (data.length) params.set('length', data.length);
		if (data.decade) params.set('decade', String(data.decade));
		if (data.sort !== 'updated') params.set('sort', data.sort);
		if (change.page && change.page > 1) params.set('page', String(change.page));
		else if (change.view) {
			params.set('view', change.view);
			if (data.page > 1) params.set('page', String(data.page));
		}
		const query = params.toString();
		return `${resolve('library')}${query ? `?${query}` : ''}`;
	};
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
		<div class="flex flex-col gap-3">
			<div class="scroll-row items-center justify-between" use:edgefade>
				<nav class="flex gap-2 md:flex-wrap" aria-label={m.library.byType}>
					<a
						href={href({ type: null })}
						class={!data.type ? 'chip-on' : 'chip'}
						aria-current={!data.type ? 'page' : undefined}>{m.library.all}</a
					>
					{#each MEDIA_TYPES as t (t)}
						<a
							href={href({ type: t })}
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
						href={href({ status: s })}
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
							<option value={g} selected={data.genre === g}>{g}</option>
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
							checked={selected.size === data.entries.length}
							onchange={(ev) => {
								selected.clear();
								if (ev.currentTarget.checked) for (const e of data.entries) selected.add(e.id);
							}}
						/>{m.library.selectAll}
					</label>
				{:else}
					<span class="text-sm text-muted tabular-nums">{data.total}</span>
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
					{#each data.entries as e, index (e.id)}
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
					{#each data.entries as e, index (e.id)}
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
			{#if data.pages > 1}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
				<nav class="flex items-center justify-center gap-4 text-sm" aria-label={m.library.pages}>
					{#if data.page > 1}
						<a href={href({ page: data.page - 1 })} class="btn-ghost" rel="prev">{m.library.prev}</a
						>
					{/if}
					<span class="text-muted">{m.library.page(data.page, data.pages)}</span>
					{#if data.page < data.pages}
						<a href={href({ page: data.page + 1 })} class="btn-ghost" rel="next">{m.library.next}</a
						>
					{/if}
				</nav>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/if}
		{:else if narrowed || data.type || data.status || data.favorite || data.muted || data.page > 1}
			<p class="text-muted">{m.library.noMatch}</p>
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
