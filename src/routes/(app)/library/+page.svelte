<script lang="ts">
	import { enhance } from '$app/forms';
	import { startBrowse } from '#lib/browse.svelte.ts';
	import { haptic } from '#lib/haptics.ts';
	import { toastError } from '#lib/toast.svelte.ts';
	import { resolve } from '$app/paths';
	import Poster from '#lib/components/Poster.svelte';
	import StartHere from '#lib/components/StartHere.svelte';
	import NewEpisodes from '#lib/components/NewEpisodes.svelte';
	import { BELL_OFF, ENTRY_STATUSES, MEDIA_TYPES, toScale } from '#lib/labels.ts';
	import { seasonLabel, seasonPosition } from '#lib/seasons.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';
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

	type Query = {
		type?: string | null;
		status?: string | null;
		favorite?: boolean;
		muted?: boolean;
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
		if (data.sort !== 'updated') params.set('sort', data.sort);
		if (change.page && change.page > 1) params.set('page', String(change.page));
		const query = params.toString();
		return `${resolve('library')}${query ? `?${query}` : ''}`;
	};
	const sorts = ['updated', 'seen', 'added', 'title', 'score'] as const;
	const tab = (active: boolean) =>
		`border-b-2 px-3.5 py-2.5 text-sm no-underline ${active ? 'border-accent font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`;
	const scale = $derived(data.ratingScale);
	// Phones: search and sort fold behind a button, open while in use
	let tools = $state(false);
	const toolsOpen = $derived(tools || !!data.q || data.sort !== 'updated');
	const allCount = $derived(Object.values(data.counts).reduce((a, b) => a + b, 0));
</script>

<svelte:head><title>{m.nav.library} · Vulu</title></svelte:head>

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
			<label class="flex items-center gap-2 text-sm text-muted">
				{m.library.sortBy}
				<select
					name="sort"
					class="h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-accent"
					onchange={(e) => e.currentTarget.form?.requestSubmit()}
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
		<ul
			class="grid [grid-template-columns:repeat(auto-fill,minmax(100px,1fr))] gap-x-3 gap-y-5 sm:[grid-template-columns:repeat(auto-fill,minmax(140px,1fr))] sm:gap-x-5 sm:gap-y-7"
		>
			{#each data.entries as e, index (e.id)}
				{@const unit = m.unit[e.type]}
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
						onclick={() => startBrowse(data.entries, index)}
					>
						<div class="relative overflow-hidden rounded-xl tile-frame">
							<Poster src={e.posterUrl} title={e.title} type={e.type} class="w-full" />
							<!-- One badge to keep small posters visible: the type is the dot's colour -->
							<span
								class="absolute top-2 left-2 flex max-w-[calc(100%-2.75rem)] items-center gap-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white sm:text-xs"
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
								<NewEpisodes count={e.aired - progress} class="absolute top-9 left-2" />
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
					{#if canBump}
						<!-- Same box as the poster (full width, 2:3), so the button sits on its corner -->
						<div class="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]">
							<form
								method="post"
								action="?/increment"
								class="pointer-events-auto absolute right-2 bottom-3"
								use:enhance={() => {
									// Shown at once, put back if the save fails
									const before = progress;
									pending = e.id;
									bumped[e.id] = before + 1;
									return async ({ result }) => {
										pending = null;
										if (result.type === 'success') {
											haptic('success');
											// The last unit finishes the work: ask for a rating (#123);
											// otherwise the episode just seen, when it has no score
											const target = {
												mediaId: e.mediaId,
												title: e.title,
												type: e.type,
												posterUrl: e.posterUrl
											};
											if (result.data?.completed)
												askRating(target, result.data.score as number | null);
											else if (result.data?.episode)
												askRating(
													{ ...target, episode: result.data.episode as EpisodeToRate },
													null
												);
										} else {
											bumped[e.id] = before;
											toastError(m.home.progressFailed);
										}
									};
								}}
							>
								<input type="hidden" name="entryId" value={e.id} />
								<button
									disabled={pending === e.id}
									aria-busy={pending === e.id}
									aria-label={m.library.plusOne(e.title)}
									class="btn-accent min-h-9 rounded-lg px-3 text-sm shadow-lg">+1</button
								>
							</form>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if data.pages > 1}
			<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
			<nav class="flex items-center justify-center gap-4 text-sm" aria-label={m.library.pages}>
				{#if data.page > 1}
					<a href={href({ page: data.page - 1 })} class="btn-ghost" rel="prev">{m.library.prev}</a>
				{/if}
				<span class="text-muted">{m.library.page(data.page, data.pages)}</span>
				{#if data.page < data.pages}
					<a href={href({ page: data.page + 1 })} class="btn-ghost" rel="next">{m.library.next}</a>
				{/if}
			</nav>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
	{:else if data.q || data.type || data.status || data.favorite || data.muted || data.page > 1}
		<p class="text-muted">{m.library.noMatch}</p>
	{:else}
		<StartHere title={m.library.empty} />
	{/if}
</div>
