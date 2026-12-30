<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import { flip } from 'svelte/animate';
	import { SvelteMap } from 'svelte/reactivity';
	import PosterToggle from '#lib/components/PosterToggle.svelte';
	import { deserialize, enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { sortable } from '#lib/sortable.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';
	import { resolve } from '$app/paths';
	import { startBrowse } from '#lib/browse.svelte.ts';
	import Poster from '#lib/components/Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import SignUpPrompt from '#lib/components/SignUpPrompt.svelte';
	import StoryButton from '#lib/components/StoryButton.svelte';
	import { MEDIA_TYPES, toScale } from '#lib/labels.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();
	const list = $derived(data.list);
	const storyHref = $derived(
		`${resolve('/(app)/lists/[id]/card.png', { id: String(list.id) })}?format=story`
	);
	let editing = $state(false);
	let confirmDelete = $state(false);
	const sorts = ['position', 'recent', 'title', 'year', 'score'] as const;
	const scale = $derived(data.ratingScale);
	const inListIds = $derived(new Set(list.items.map((i) => i.mediaId)));
	// Filtered in the page: lists are small, and the search above still knows every item
	const shown = $derived(data.type ? list.items.filter((i) => i.type === data.type) : list.items);
	// Ranks (#78) only make sense in list order with every work shown
	const ranks = $derived(list.isRanked && data.sort === 'position' && !data.type);
	// Shown in the new order at once; the server's answer (or a failure) sets it again
	let items = $derived(shown);
	let dragged: number | null = null;
	const moved = <T,>(all: T[], from: number, to: number) => {
		const next = all.toSpliced(from, 1);
		next.splice(to, 0, all[from]);
		return next;
	};
	async function place(mediaId: number, rank: number) {
		try {
			const res = await postAction('?/move', { mediaId, rank });
			if (deserialize(await res.text()).type !== 'success') throw new Error('move');
			done();
		} catch {
			toastError(m.lists.moveFailed);
		}
		await invalidateAll();
	}
	// An empty list opens on works of the library: they stay while it fills up, until the next visit
	let kept: { list: number; works: typeof data.starters } | null = null;
	const starters = $derived.by(() => {
		if (data.starters.length) kept = { list: list.id, works: data.starters };
		return kept?.list === list.id ? kept.works : [];
	});
	/** Taps on their way: shown at once, until the list says so itself. */
	const tapped = new SvelteMap<number, boolean>();
	// One request at a time: each work takes the place after the last one
	let saving = Promise.resolve();
	function toggleStarter(mediaId: number, on: boolean) {
		tapped.set(mediaId, on);
		saving = saving.then(() => saveStarter(mediaId, on));
	}
	async function saveStarter(mediaId: number, on: boolean) {
		try {
			const res = await postAction(on ? '?/add' : '?/remove', { mediaId });
			if (deserialize(await res.text()).type !== 'success') throw new Error('starter');
			await invalidateAll();
		} catch {
			toastError(m.lists.startersFailed);
		}
		// Tapped again meanwhile: the later request answers for it
		if (tapped.get(mediaId) === on) tapped.delete(mediaId);
	}
	const presentTypes = $derived(MEDIA_TYPES.filter((t) => list.items.some((i) => i.type === t)));
	const typeHref = (type: string | null) => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read once, not state
		const params = new URLSearchParams();
		if (type) params.set('type', type);
		if (data.sort !== 'position') params.set('sort', data.sort);
		if (data.q) params.set('q', data.q);
		const query = params.toString();
		return `${resolve('/(app)/lists/[id]', { id: String(list.id) })}${query ? `?${query}` : ''}`;
	};

	// Results as you type, like the header search: re-submits the GET form (the load searches)
	let typingTimer: ReturnType<typeof setTimeout> | undefined;
	function searchAsYouType(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		clearTimeout(typingTimer);
		const query = input.value.trim();
		if (query.length === 1) return;
		typingTimer = setTimeout(() => input.form?.requestSubmit(), 250);
	}
</script>

<Meta
	title={list.name}
	description={`${m.lists.by(list.displayName || list.username)} · ${m.common.works(list.items.length)}${list.description ? ` · ${list.description}` : ''}`}
	card={`/lists/${list.id}/card.png`}
/>

<div class="flex flex-col gap-9">
	<div class="flex flex-col gap-3">
		<p class="eyebrow">
			{#if list.isOwner}
				<a href={resolve('lists')} class="text-muted no-underline hover:text-ink">{m.lists.mine}</a>
			{:else}
				{m.lists.of}
				<a
					href={resolve('/(app)/u/[username]', { username: list.username })}
					class="text-muted hover:text-ink">{list.displayName || list.username}</a
				>
			{/if}
		</p>
		<h1 class="h1">{list.name}</h1>
		{#if list.description}<p class="max-w-2xl text-muted">{list.description}</p>{/if}
		<p class="text-sm text-muted">
			{m.common.works(list.items.length)}{list.likes
				? ` · ${m.lists.likes(list.likes)}`
				: ''}{list.isOwner
				? ` · ${list.visibility === 'public' ? m.lists.onProfile : m.common.private}`
				: ''}
		</p>
		{#if !list.isOwner}
			<div class="flex flex-wrap gap-2">
				<ShareButton title={list.name} />
				<StoryButton href={storyHref} file="vulu-list-{list.id}.png" title={list.name} />
				{#if data.user}
					<!-- Likes (#83): the home page shows the most liked lists -->
					<form method="post" action="?/like" use:enhance>
						<input type="hidden" name="like" value={String(!list.liked)} />
						<button
							class="btn-ghost {list.liked ? 'border-anime text-anime' : ''}"
							aria-pressed={list.liked}
							>{list.liked ? `♥ ${m.lists.liked}` : `♡ ${m.lists.like}`}</button
						>
					</form>
					<form method="post" action="?/copy">
						<button class="btn-ghost">{m.lists.copy}</button>
					</form>
				{/if}
			</div>
			{#if !data.user}
				<SignUpPrompt title={m.prompt.list} text={m.prompt.listText} />
			{/if}
		{/if}
		{#if list.isOwner && !editing}
			<div class="flex flex-wrap gap-2">
				{#if list.visibility === 'public'}<ShareButton title={list.name} /><StoryButton
						href={storyHref}
						file="vulu-list-{list.id}.png"
						title={list.name}
					/>{/if}
				<button type="button" class="btn-ghost" onclick={() => (editing = true)}
					>{m.lists.edit}</button
				>
				<!-- Confirmed in the page: native confirm() is blocked in some browsers and webviews -->
				{#if confirmDelete}
					<form method="post" action="?/delete" use:enhance class="flex items-center gap-2">
						<span class="text-sm">{m.lists.confirmDelete}</span>
						<button class="btn bg-danger text-sm text-bg">{m.common.delete}</button>
						<button type="button" class="btn-ghost text-sm" onclick={() => (confirmDelete = false)}
							>{m.common.cancel}</button
						>
					</form>
				{:else}
					<button type="button" class="btn-ghost text-danger" onclick={() => (confirmDelete = true)}
						>{m.common.delete}</button
					>
				{/if}
			</div>
		{/if}
	</div>

	{#if list.isOwner && editing}
		<form
			method="post"
			action="?/update"
			use:enhance={() =>
				async ({ result, update }) => {
					await update({ reset: false });
					if (result.type === 'success') editing = false;
				}}
			class="flex max-w-xl flex-col gap-3 card p-5 max-sm:p-4"
		>
			<input
				name="name"
				required
				maxlength="80"
				value={list.name}
				aria-label={m.lists.name}
				class="field"
			/>
			<textarea
				name="description"
				maxlength="500"
				rows="2"
				placeholder={m.lists.descriptionPlaceholder}
				aria-label={m.lists.description}
				class="field py-2.5">{list.description ?? ''}</textarea
			>
			<label class="flex min-h-11 items-center gap-2.5 text-sm">
				<input
					type="checkbox"
					name="public"
					checked={list.visibility === 'public'}
					class="size-4 accent-accent"
				/>
				{m.lists.public}
			</label>
			<label class="flex min-h-11 items-center gap-2.5 text-sm">
				<input type="checkbox" name="ranked" checked={list.isRanked} class="size-4 accent-accent" />
				<span>{m.lists.ranked} <span class="text-muted">· {m.lists.rankedHelp}</span></span>
			</label>
			<div class="flex items-center gap-3">
				<button class="btn-ink">{m.common.save}</button>
				<button type="button" class="btn-ghost" onclick={() => (editing = false)}
					>{m.common.cancel}</button
				>
				{#if form?.error}<p role="alert" class="text-sm text-danger">{form.error}</p>{/if}
			</div>
		</form>
	{/if}

	{#if list.isOwner}
		<section aria-labelledby="add-title" class="flex flex-col gap-3">
			<h2 id="add-title" class="sr-only">{m.quickAdd.title}</h2>
			<form
				method="get"
				role="search"
				class="flex gap-2"
				data-sveltekit-reset="false"
				data-sveltekit-replacestate
			>
				{#if data.sort !== 'position'}<input type="hidden" name="sort" value={data.sort} />{/if}
				{#if data.type}<input type="hidden" name="type" value={data.type} />{/if}
				<input
					type="search"
					name="q"
					defaultValue={data.q}
					placeholder={m.lists.addPlaceholder}
					aria-label={m.lists.addLabel}
					autocomplete="off"
					class="field min-w-0 flex-1 text-sm"
					oninput={searchAsYouType}
				/>
				<button class="btn-ghost">{m.lists.search}</button>
			</form>
			{#if data.q}
				{#if data.results.length}
					<ul class="grid grid-cols-1 gap-2 sm:grid-cols-2">
						{#each data.results as r (r.id)}
							{@const inList = inListIds.has(r.id)}
							<li class="flex items-center gap-3 card p-2">
								<Poster src={r.posterUrl} title={r.title} class="w-10 shrink-0 rounded-md" />
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-semibold">{r.title}</p>
									<p class="text-[13px] text-muted">
										{m.type[r.type]}{r.year ? ` · ${r.year}` : ''}
									</p>
								</div>
								{#if inList}
									<span class="px-2 text-[13px] text-muted">{m.lists.inList} ✓</span>
								{:else}
									<form
										method="post"
										action="?q={encodeURIComponent(data.q)}&sort={data.sort}&type={data.type ??
											''}&/add"
										use:enhance={() =>
											({ update }) =>
												update({ reset: false })}
									>
										<input type="hidden" name="mediaId" value={r.id} />
										<button class="btn-ghost text-sm" aria-label={m.lists.addWork(r.title)}
											>{m.quickAdd.add}</button
										>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
				<p class="text-[13px] text-muted">
					{data.results.length ? m.quickAdd.notFound : m.lists.notInCatalogue}
					<a href="{resolve('search')}?q={encodeURIComponent(data.q)}">{m.lists.searchProviders}</a
					>{m.lists.thenAdd}
				</p>
			{:else if starters.length}
				<h3 class="mt-2 h2">{m.lists.starters}</h3>
				<ul class="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-6">
					{#each starters as w (w.mediaId)}
						{@const on = tapped.get(w.mediaId) ?? inListIds.has(w.mediaId)}
						<li>
							<PosterToggle work={w} {on} ontoggle={() => toggleStarter(w.mediaId, !on)} />
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	{#if list.items.length > 1}
		<div class="-mb-4 flex flex-wrap items-center justify-between gap-3">
			{#if presentTypes.length > 1}
				<!-- eslint-disable svelte/no-navigation-without-resolve -- typeHref() builds on resolve() -->
				<nav class="flex flex-wrap gap-2" aria-label={m.library.byType}>
					<a
						href={typeHref(null)}
						class={!data.type ? 'chip-on' : 'chip'}
						aria-current={!data.type ? 'page' : undefined}
						data-sveltekit-reset="false">{m.library.all}</a
					>
					{#each presentTypes as t (t)}
						<a
							href={typeHref(data.type === t ? null : t)}
							class={data.type === t ? 'chip-on' : 'chip'}
							aria-current={data.type === t ? 'page' : undefined}
							data-sveltekit-reset="false">{m.typePlural[t]}</a
						>
					{/each}
				</nav>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/if}
			<form method="get" class="ml-auto flex" data-sveltekit-reset="false">
				{#if data.q}<input type="hidden" name="q" value={data.q} />{/if}
				{#if data.type}<input type="hidden" name="type" value={data.type} />{/if}
				<label class="flex items-center gap-2 text-sm text-muted">
					{m.library.sortBy}
					<select
						name="sort"
						class="h-10 rounded-xl border border-line bg-surface px-3 text-sm text-ink focus:border-accent"
						onchange={(e) => e.currentTarget.form?.requestSubmit()}
					>
						{#each sorts as o (o)}
							<option value={o} selected={data.sort === o}>{m.lists.sorts[o]}</option>
						{/each}
					</select>
				</label>
				<noscript><button class="ml-2 btn-ghost">{m.lists.sort}</button></noscript>
			</form>
		</div>
	{/if}

	{#if shown.length}
		<ol
			use:sortable={{
				disabled: !list.isOwner || !ranks,
				handle: '[data-grip]',
				onmove: (from, to) => {
					dragged ??= items[from].mediaId;
					items = moved(items, from, to);
				},
				ondrop: () => {
					if (dragged !== null)
						void place(dragged, items.findIndex((i) => i.mediaId === dragged) + 1);
					dragged = null;
				}
			}}
			class="grid [grid-template-columns:repeat(auto-fill,minmax(140px,1fr))] gap-x-5 gap-y-7"
		>
			{#each items as item, index (item.mediaId)}
				<li
					class="relative flex flex-col gap-2 data-dragging:z-10 data-dragging:opacity-90"
					animate:flip={{ duration: 200 }}
				>
					<a
						href={resolve('/(app)/media/[id]', { id: String(item.mediaId) })}
						class="group flex flex-col gap-2.5 text-ink no-underline"
						onclick={() => startBrowse(items, index)}
						use:workmenu={{ work: workOf(item) }}
					>
						<div class="relative overflow-hidden rounded-xl tile-frame">
							{#if ranks}
								<span
									class="absolute top-1.5 left-1.5 z-10 grid min-w-8 place-items-center rounded-lg bg-bg/85 px-1.5 py-0.5 font-display text-lg font-extrabold text-accent tabular-nums"
									>{index + 1}</span
								>
							{/if}
							<Poster src={item.posterUrl} title={item.title} class="w-full" />
						</div>
						<div>
							<p class="leading-snug font-semibold group-hover:underline">{item.title}</p>
							<p class="mt-0.5 text-[13px] text-muted">
								{[
									m.type[item.type],
									item.year,
									item.score !== null && `★ ${toScale(item.score, scale)}`
								]
									.filter(Boolean)
									.join(' · ')}
							</p>
						</div>
					</a>
					{#if list.isOwner}
						<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
							{#if ranks}
								<form method="post" action="?/move" use:enhance class="flex gap-1">
									<input type="hidden" name="mediaId" value={item.mediaId} />
									<button
										name="up"
										value="true"
										disabled={index === 0}
										aria-label={m.lists.moveUp(item.title)}
										class="grid size-8 cursor-pointer place-items-center rounded-full border border-line text-sm hover:border-muted disabled:cursor-default disabled:opacity-40"
										>↑</button
									>
									<button
										name="up"
										value="false"
										disabled={index === items.length - 1}
										aria-label={m.lists.moveDown(item.title)}
										class="grid size-8 cursor-pointer place-items-center rounded-full border border-line text-sm hover:border-muted disabled:cursor-default disabled:opacity-40"
										>↓</button
									>
								</form>
								<!-- The rank typed, or the grip dragged -->
								<form method="post" action="?/move" class="flex items-center gap-1" use:enhance>
									<input type="hidden" name="mediaId" value={item.mediaId} />
									<input
										name="rank"
										type="number"
										inputmode="numeric"
										min="1"
										max={items.length}
										value={index + 1}
										aria-label={m.lists.rankOf(item.title)}
										class="h-8 w-11 [appearance:textfield] rounded-lg border border-line bg-surface px-1 text-center text-base font-semibold tabular-nums focus:border-accent sm:text-sm [&::-webkit-inner-spin-button]:appearance-none"
										onfocus={(e) => e.currentTarget.select()}
										onchange={(e) => {
											const rank = Math.min(
												items.length,
												Math.round(Number(e.currentTarget.value))
											);
											if (rank >= 1) {
												items = moved(items, index, rank - 1);
												void place(item.mediaId, rank);
											} else e.currentTarget.value = String(index + 1);
										}}
									/>
								</form>
								<span
									data-grip
									aria-hidden="true"
									title={m.lists.drag}
									class="grid size-8 cursor-grab touch-none place-items-center rounded-lg text-muted select-none hover:text-ink"
									><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"
										><path
											d="M8 4h3v3H8zM13 4h3v3h-3zM8 10.5h3v3H8zM13 10.5h3v3h-3zM8 17h3v3H8zM13 17h3v3h-3z"
										/></svg
									></span
								>
							{/if}
							<form method="post" action="?/remove" use:enhance>
								<input type="hidden" name="mediaId" value={item.mediaId} />
								<button
									class="cursor-pointer text-[13px] text-muted underline hover:text-danger"
									aria-label={m.lists.removeWork(item.title)}>{m.lists.remove}</button
								>
							</form>
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	{:else if !starters.length}
		<p class="text-muted">
			{list.isOwner ? m.lists.emptyOwner : m.lists.empty}
		</p>
	{/if}
</div>
