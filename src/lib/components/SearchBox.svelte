<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Poster from '#lib/components/Poster.svelte';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import { isMediaType, MEDIA_TYPES, type EntryStatus, type MediaType } from '#lib/labels.ts';
	import { statusName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { openResult } from '#lib/open-work.ts';
	import { askRating } from '#lib/rating.svelte.ts';
	import { relevance } from '#lib/relevance.ts';
	import { remoteWaves } from '#lib/search-waves.ts';
	import { done, toastError } from '#lib/toast.svelte.ts';
	import { forgetEntries } from '#lib/work-menu.svelte.ts';
	import { edgefade } from '#lib/edgefade.ts';
	import {
		clearSearches,
		forgetSearch,
		pickSearchType,
		recentSearches,
		searchType
	} from '#lib/recent-searches.svelte.ts';
	import { scanUi } from '#lib/search-ui.svelte.ts';

	const m = $derived(i18n.m);

	type Suggestion = {
		/** Null for a provider result not in the catalogue yet: imported when opened. */
		id: number | null;
		provider?: string;
		externalId?: string;
		type: MediaType;
		title: string;
		posterUrl: string | null;
		year: number | null;
		/** The member's status for it, when it is in their library. */
		status: EntryStatus | null;
		/** A provider result's place among those of its wave (`suggestionRank`). */
		rank?: number;
	};
	const keyOf = (s: Suggestion) => (s.id === null ? `${s.provider}:${s.externalId}` : String(s.id));

	let { class: cls = '' }: { class?: string } = $props();

	let input: HTMLInputElement | undefined = $state();
	const onSearchPage = $derived(page.url.pathname === resolve('search'));
	let q = $derived(onSearchPage ? (page.url.searchParams.get('q') ?? '') : '');
	// The type searched in (#169): the results page's, else the one picked during this session
	let type = $derived.by((): MediaType | null => {
		const t = page.url.searchParams.get('type');
		return onSearchPage && page.url.searchParams.get('q')
			? isMediaType(t)
				? t
				: null
			: searchType.value;
	});
	const TYPES = [null, ...MEDIA_TYPES];
	let local = $state<Suggestion[]>([]);
	// Then what providers know (`remoteWaves`), added below: a row on screen never moves
	let remote = $state<Suggestion[]>([]);
	/** The types whose provider has not answered yet. */
	let waiting = $state<MediaType[]>([]);
	const ROWS = 7;
	const PER_WAVE = 4;
	const suggestions = $derived([...local, ...remote].slice(0, ROWS));
	let open = $state(false);
	let focused = $state(false);
	let active = $state(-1);
	let timers: ReturnType<typeof setTimeout>[] = [];
	let controller: AbortController | undefined;

	const href = (s: Suggestion) =>
		s.id === null
			? searchHref(s.title, s.type)
			: resolve('/(app)/media/[id]', { id: String(s.id) });
	const searchHref = (query: string, t: MediaType | null) =>
		`${resolve('search')}?${new URLSearchParams({ q: query, ...(t && { type: t }) })}`;
	// Empty and focused: the recent searches of this device (#128) instead of suggestions
	const recents = $derived(focused && !q.trim() ? recentSearches() : []);

	/** Drops what was asked: a newer keystroke, or the box left. */
	function stop() {
		timers.forEach(clearTimeout);
		timers = [];
		controller?.abort();
		waiting = [];
	}

	function suggest() {
		stop();
		active = -1;
		const query = q.trim();
		// Until the next answers, only what still fits
		remote = remote.filter((s) => relevance(query, s.title) > 0);
		if (query.length < 2) return void (local = remote = []);
		const { signal } = (controller = new AbortController());
		const ask = async (params: Record<string, string>): Promise<Suggestion[]> => {
			const res = await fetch(
				`${resolve('search/suggest')}?${new URLSearchParams({ q: query, ...params })}`,
				{ signal }
			);
			return res.ok ? res.json() : [];
		};
		const typed = performance.now();
		timers.push(
			setTimeout(async () => {
				try {
					local = await ask(type ? { type } : {});
				} catch {
					// Aborted by a newer keystroke, or offline: the form still works on Enter
					return;
				}
				const waves = remoteWaves(type, local.length);
				waiting = waves.flatMap((w) => w.types);
				if (!waves.length) remote = [];
				waves.forEach((wave, i) =>
					timers.push(
						setTimeout(
							async () => {
								const answers = await Promise.all(
									wave.types.map((from) => ask({ from }).catch(() => []))
								);
								if (signal.aborted) return;
								const found = answers.flat().sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0));
								remote = [...(i ? remote : []), ...found.slice(0, PER_WAVE)];
								waiting = waiting.filter((t) => !wave.types.includes(t));
							},
							Math.max(0, wave.after - (performance.now() - typed))
						)
					)
				);
			}, 150)
		);
	}

	function openSuggestion(s: Suggestion) {
		close();
		if (s.id === null) void openResult(s);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- href() resolves
		else void goto(href(s));
	}

	/** Seen, from its row: added as finished, the date guessed, then its rating is offered. */
	let adding = $state<string | null>(null);
	async function markSeen(s: Suggestion) {
		if (adding) return;
		adding = keyOf(s);
		const before = s.status;
		s.status = 'completed';
		try {
			const res = await fetch(resolve('entry'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					mediaId: s.id,
					type: s.type,
					provider: s.provider,
					externalId: s.externalId,
					status: 'completed',
					guessWhen: true
				})
			});
			if (!res.ok) throw new Error(`entry: ${res.status}`);
			const { mediaId, score } = (await res.json()) as { mediaId: number; score: number | null };
			forgetEntries();
			askRating({ mediaId, title: s.title, type: s.type, posterUrl: s.posterUrl }, score);
			done();
		} catch {
			s.status = before;
			toastError(m.search.importFailed);
		}
		adding = null;
	}

	/** Picks the type; the field keeps its focus (and phones their keyboard). */
	function choose(t: MediaType | null) {
		type = t;
		pickSearchType(t);
		suggest();
	}

	/** Leaves the box: lists and type chips close (they show while it has focus). */
	function close() {
		open = false;
		stop();
		input?.blur();
	}

	function onkeydown(e: KeyboardEvent) {
		// Alt+← / → goes through the types without leaving the field
		if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
			e.preventDefault();
			const step = e.key === 'ArrowRight' ? 1 : TYPES.length - 1;
			return choose(TYPES[(TYPES.indexOf(type) + step) % TYPES.length]);
		}
		if (open && recents.length) return recentKeys(e);
		if (e.key === 'Escape' && open) return close();
		if (!open || !suggestions.length) return;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const n = suggestions.length;
			active = e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n;
		} else if (e.key === 'Enter' && active >= 0) {
			e.preventDefault();
			openSuggestion(suggestions[active]);
		}
	}

	function recentKeys(e: KeyboardEvent) {
		const n = recents.length;
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			active = e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n;
		} else if (e.key === 'Enter' && active >= 0) {
			e.preventDefault();
			close();
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- searchHref() resolves
			goto(searchHref(recents[active].q, recents[active].type));
		} else if (e.key === 'Escape') {
			close();
		}
	}

	// "/" focuses the search from anywhere, except while typing in a field
	function onWindowKeydown(e: KeyboardEvent) {
		const target = e.target as HTMLElement;
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
		if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
		e.preventDefault();
		input?.focus();
		input?.select();
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

<form
	action={resolve('search')}
	method="get"
	role="search"
	class="group relative flex h-11 min-w-0 items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 focus-within:border-accent {cls}"
	onsubmit={(e) => {
		// Without JavaScript the form sends `type` itself (the radios); here "All" leaves no `type=`
		e.preventDefault();
		close();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- searchHref() resolves
		goto(searchHref(q.trim(), type));
	}}
>
	<svg
		aria-hidden="true"
		class="shrink-0 text-muted"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg
	>
	<input
		bind:this={input}
		bind:value={q}
		type="search"
		name="q"
		autocomplete="off"
		placeholder={m.searchBox.placeholder}
		aria-label={m.common.search}
		role="combobox"
		aria-expanded={open && (!!q.trim() || recents.length > 0)}
		aria-controls="search-suggestions"
		aria-autocomplete="list"
		aria-activedescendant={active >= 0 ? `suggestion-${active}` : undefined}
		class="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
		oninput={() => {
			open = true;
			suggest();
		}}
		onfocus={() => {
			open = focused = true;
			active = -1;
		}}
		onblur={() => {
			open = focused = false;
			stop();
		}}
		{onkeydown}
	/>
	{#if !q}
		<!-- A paper book: its bar code finds the exact edition. mousedown is prevented so the tap lands -->
		<button
			type="button"
			aria-label={m.scan.open}
			title={m.scan.open}
			class="-mr-1.5 grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
			onmousedown={(e) => e.preventDefault()}
			onclick={() => {
				input?.blur();
				scanUi.open = true;
			}}
			><svg
				aria-hidden="true"
				width="20"
				height="20"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9v6M11 9v6M13.5 9v6M16 9v6"></path></svg
			></button
		>
	{/if}
	{#if !q && !focused}
		<kbd
			class="hidden rounded-md border border-line px-1.5 font-sans text-xs text-muted md:block"
			title={m.searchBox.shortcut}
			aria-hidden="true">/</kbd
		>
	{/if}

	<!-- Shown while the box has focus (also without JavaScript). mousedown and pointerdown are
		 prevented so the input keeps focus, and iOS its keyboard, until the tap lands -->
	<div
		class="absolute inset-x-0 top-full z-40 mt-2 hidden flex-col card p-1.5 shadow-xl group-focus-within:flex"
		onmousedown={(e) => e.preventDefault()}
		onpointerdown={(e) => e.preventDefault()}
		role="presentation"
	>
		<!-- Type chips (#169): radios of the form, so a search without JavaScript keeps the type -->
		<div
			class="flex [scrollbar-width:none] gap-1.5 overflow-x-auto p-1 *:shrink-0"
			role="radiogroup"
			aria-label={m.searchBox.types}
			data-no-swipe
			use:edgefade
		>
			{#each TYPES as t (t ?? 'all')}
				<!-- A tap on the label would focus its radio: picked here instead, so the field keeps
					 focus. Keyboard use (arrows, Space) goes through the radio's own events. -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
				<label
					onclick={(e) => {
						if (e.target !== e.currentTarget) return;
						e.preventDefault();
						choose(t);
					}}
					class="relative chip cursor-pointer whitespace-nowrap has-checked:border-ink has-checked:bg-ink has-checked:text-bg has-focus-visible:outline-2 has-focus-visible:outline-accent"
					><input
						type="radio"
						name="type"
						value={t ?? ''}
						checked={type === t}
						onchange={() => choose(t)}
						class="sr-only"
					/>{t ? m.typePlural[t] : m.library.all}</label
				>
			{/each}
		</div>
		{#if open && recents.length}
			<div class="mt-1 flex flex-col border-t border-line pt-1">
				<div class="flex items-center justify-between px-2.5 pt-1 pb-1.5">
					<span class="text-xs font-semibold text-muted">{m.searchBox.recent}</span>
					<button
						type="button"
						class="cursor-pointer text-xs text-muted hover:text-ink"
						onclick={clearSearches}>{m.searchBox.clear}</button
					>
				</div>
				<ul id="search-suggestions" role="listbox" aria-label={m.searchBox.recent}>
					{#each recents as r, i (`${r.type}:${r.q}`)}
						<li
							id="suggestion-{i}"
							role="option"
							aria-selected={i === active}
							class="flex items-center rounded-lg hover:bg-surface-2 {i === active
								? 'bg-surface-2'
								: ''}"
						>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- searchHref() resolves -->
							<a
								href={searchHref(r.q, r.type)}
								class="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-sm text-ink no-underline"
								onclick={close}
								><svg
									aria-hidden="true"
									class="shrink-0 text-muted"
									width="15"
									height="15"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
									><path d="M3 12a9 9 0 1 0 3-6.7L3 8"></path><path d="M3 3v5h5M12 7v5l3 2"
									></path></svg
								><span class="truncate">{r.q}</span>{#if r.type}<TypeTag type={r.type} />{/if}</a
							>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
							<button
								type="button"
								class="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:text-ink"
								aria-label={m.searchBox.forget(r.q)}
								onclick={() => forgetSearch(r)}
								><svg
									aria-hidden="true"
									width="14"
									height="14"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg
								></button
							>
						</li>
					{/each}
				</ul>
			</div>
		{:else if open && q.trim()}
			<div class="mt-1 flex flex-col border-t border-line pt-1">
				<!-- Always there, first, and what Enter does: the catalogue may know nothing of it.
				     A link, not a submit button, whose submission would break as the list closes -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -- searchHref() and href() resolve -->
				<a
					href={searchHref(q.trim(), type)}
					class="flex min-h-11 items-center gap-3 rounded-lg px-2.5 text-sm font-semibold text-ink no-underline hover:bg-surface-2 {active <
					0
						? 'bg-surface-2'
						: ''}"
					onclick={close}
					><svg
						aria-hidden="true"
						class="shrink-0 text-muted"
						width="17"
						height="17"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg
					><span class="min-w-0 flex-1 truncate"
						>{m.searchBox.everywhere(q.trim(), type && m.typePlural[type])}</span
					><span aria-hidden="true" class="text-muted">›</span></a
				>
				<ul id="search-suggestions" role="listbox" aria-label={m.searchBox.suggestions}>
					{#each suggestions as s, i (keyOf(s))}
						<li
							id="suggestion-{i}"
							role="option"
							aria-selected={i === active}
							class="flex items-center rounded-lg hover:bg-surface-2 {i === active
								? 'bg-surface-2'
								: ''}"
						>
							<a
								href={href(s)}
								class="flex min-w-0 flex-1 items-center gap-3 p-1.5 text-ink no-underline"
								onclick={(e) => {
									if (s.id !== null) return close();
									e.preventDefault();
									openSuggestion(s);
								}}
							>
								<Poster src={s.posterUrl} title={s.title} type={s.type} class="w-8 rounded-md" />
								<span class="flex min-w-0 flex-col gap-0.5">
									<span class="truncate text-sm font-semibold">{s.title}</span>
									<span class="flex items-center gap-2 text-xs text-muted"
										><TypeTag type={s.type} />{s.year ?? ''}</span
									>
								</span>
							</a>
							{#if s.status}
								<span class="shrink-0 px-2.5 text-xs font-semibold text-muted"
									>{statusName(m, s.status, s.type)}</span
								>
							{:else if page.data.user}
								{@const name = statusName(m, 'completed', s.type)}
								<button
									type="button"
									class="mr-1 grid size-10 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:text-ink"
									aria-label={m.search.addAs(s.title, name)}
									title={name}
									disabled={adding !== null}
									onclick={() => markSeen(s)}
									><svg
										aria-hidden="true"
										width="19"
										height="19"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2.2"
										stroke-linecap="round"
										stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
									></button
								>
							{/if}
						</li>
					{/each}
				</ul>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{#if waiting.length && suggestions.length < ROWS}
					{#if type || waiting.includes('movie')}
						<div class="flex items-center gap-3 p-1.5" role="status">
							<span class="sr-only">{m.searchBox.looking}</span>
							<span class="h-12 w-8 shrink-0 shimmer rounded-md"></span>
							<span class="flex flex-1 flex-col gap-1.5">
								<span class="h-3.5 w-1/2 shimmer rounded"></span>
								<span class="h-3 w-1/4 shimmer rounded"></span>
							</span>
						</div>
					{/if}
					{#if !type}<p class="px-2.5 py-1.5 text-xs text-muted">{m.searchBox.coming}</p>{/if}
				{/if}
			</div>
		{/if}
	</div>
</form>
