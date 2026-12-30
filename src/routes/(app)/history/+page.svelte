<script lang="ts">
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onDestroy } from 'svelte';
	import { startBrowse } from '#lib/browse.svelte.ts';
	import { editCompletion } from '#lib/completion.svelte.ts';
	import { edgefade } from '#lib/edgefade.ts';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import EpisodeStill from '#lib/components/EpisodeStill.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { statusName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { MEDIA_TYPES, toScale, type MediaType } from '#lib/labels.ts';
	import { openSearch } from '#lib/search-ui.svelte.ts';
	import { done, toastError } from '#lib/toast.svelte.ts';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import type { PageProps } from './$types';

	const m = $derived(i18n.m);
	let { data }: PageProps = $props();
	const f = $derived(data.filters);
	type Row = (typeof data.rows)[number];

	// Filters live in the URL, like the stats page
	type Period = typeof f.period;
	function href(p: { types?: MediaType[]; period?: Period; imports?: boolean }) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read once, not state
		const q = new URLSearchParams();
		for (const t of p.types ?? f.types) q.append('type', t);
		const period = p.period ?? f.period;
		if (period !== 'all') q.set('period', String(period));
		// A day from the stats calendar stays until a period is picked
		if (f.day && !p.period) q.set('jour', f.day);
		if (f.q) q.set('q', f.q);
		if (!(p.imports ?? f.imports)) q.set('imports', '0');
		return `${resolve('history')}${q.size ? `?${q}` : ''}`;
	}
	const toggleType = (t: MediaType) => {
		const next = f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t];
		return next.length === MEDIA_TYPES.length ? [] : next;
	};
	const thisYear = $derived(Number(data.today.slice(0, 4)));
	const periods = $derived<Period[]>(['4w', '12m', thisYear, thisYear - 1, 'all']);
	const periodLabel = (p: Period) => (typeof p === 'number' ? String(p) : m.stats.periods[p]);
	const filtered = $derived(!!(f.types.length || f.period !== 'all' || f.day || f.q || !f.imports));

	// Day keys are Paris days: formatted at noon UTC, they stay the same day
	const tag = $derived(intlLocale[i18n.locale]);
	const fmt = (o: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(tag, { timeZone: 'UTC', ...o });
	const noon = (key: string) =>
		new Date(
			`${key.length === 4 ? `${key}-01-01` : key.length === 7 ? `${key}-01` : key}T12:00:00Z`
		);
	const yesterday = $derived(
		new Date(Date.parse(`${data.today}T12:00:00Z`) - 864e5).toISOString().slice(0, 10)
	);
	function heading(key: string | null) {
		if (key === null) return m.history.unknownDate;
		if (key.length === 4) return key;
		if (key.length === 7) return fmt({ month: 'long', year: 'numeric' }).format(noon(key));
		if (key === data.today) return m.history.today;
		if (key === yesterday) return m.history.yesterday;
		return fmt({
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			...(key.slice(0, 4) !== data.today.slice(0, 4) && { year: 'numeric' })
		}).format(noon(key));
	}

	type Ep = NonNullable<Row['toEpisode']>;
	const epName = (e: Ep) =>
		e.season === null ? m.episode.absolute(e.number) : m.episode.season(e.season, e.number);
	/** "S2E5 · Title", "S1E3 – E6", "Chapters 41 – 43", "Completed", "Rewatch #1" (#157, #175). */
	function label(r: Row) {
		const n = r.amount ?? 0;
		if (r.kind === 'completed')
			return r.viewing && r.viewing > 1
				? m.history.rewatch(r.viewing - 1, r.type === 'manga' || r.type === 'book')
				: statusName(m, 'completed', r.type);
		if (r.kind === 'volume') return m.media.volumes(n);
		const to = r.progressAfter;
		// Logged before #157: only the amount
		if (to === null || n <= 0)
			return r.kind === 'episode'
				? m.stats.episodeCount(n)
				: r.kind === 'chapter'
					? m.stats.chapterCount(n)
					: m.stats.pageCount(n);
		const from = to - n + 1;
		if (r.kind === 'chapter')
			return n === 1 ? m.media.journalChapter(to) : m.media.journalChapters(from, to);
		if (r.kind === 'pages')
			return n === 1 ? m.media.journalPage(to) : m.media.journalPages(from, to);
		const a = r.fromEpisode;
		const b = r.toEpisode;
		if (n === 1) return b ? [epName(b), b.title].filter(Boolean).join(' · ') : m.media.episode(to);
		if (!a || !b) return m.media.journalEpisodes(from, to);
		if (a.season !== null && a.season === b.season)
			return `${epName(a)} – ${m.episode.short(b.number)}`;
		return `${epName(a)} – ${epName(b)}`;
	}
	const scale = $derived(data.ratingScale);

	// Swiping goes along the works of the page, each once, in their order
	const works = $derived(
		[...new Map(data.rows.map((r) => [r.mediaId, r])).values()].map((r) => ({
			mediaId: r.mediaId,
			title: r.title,
			type: r.type,
			posterUrl: r.posterUrl
		}))
	);
	const browse = (mediaId: number) =>
		startBrowse(
			works,
			works.findIndex((w) => w.mediaId === mediaId)
		);
	const mediaHref = (id: number) => resolve('/(app)/media/[id]', { id: String(id) });

	// Deleting a row (like the journal, #164): it leaves at once, its undo stays a few seconds,
	// the deletion is only sent then (or when leaving the page)
	const UNDO_MS = 6000;
	let menu = $state<number | null>(null);
	let pending = $state<Record<number, Row>>({});
	// Timers only, never drawn
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const timers = new Map<number, ReturnType<typeof setTimeout>>();
	function send(rowId: number, keepalive = false) {
		clearTimeout(timers.get(rowId));
		timers.delete(rowId);
		const r = pending[rowId];
		if (!r) return;
		const body = new FormData();
		body.set('mediaId', String(r.mediaId));
		body.set('ids', r.ids.join(','));
		const sent = fetch(`${resolve('history')}?/forget`, {
			method: 'POST',
			body,
			keepalive,
			headers: { 'x-sveltekit-action': 'true' }
		});
		if (keepalive) {
			delete pending[rowId];
			return;
		}
		sent
			.then(async (res) => {
				const result = res.ok ? await res.json() : null;
				if (result?.type !== 'success') toastError(m.history.failed);
				await invalidateAll();
			})
			.catch(() => toastError(m.history.failed))
			.finally(() => delete pending[rowId]);
	}
	function forget(r: Row) {
		menu = null;
		pending[r.id] = r;
		done();
		timers.set(
			r.id,
			setTimeout(() => send(r.id), UNDO_MS)
		);
	}
	function undo(rowId: number) {
		clearTimeout(timers.get(rowId));
		timers.delete(rowId);
		delete pending[rowId];
	}
	const flush = () => {
		for (const rowId of [...timers.keys()]) send(rowId, true);
	};
	beforeNavigate(flush);
	onDestroy(flush);
</script>

<svelte:head><title>{m.nav.history} · Vulu</title></svelte:head>

<div class="flex flex-col gap-6">
	<div class="flex flex-col gap-1">
		<h1 class="h1">{m.nav.history}</h1>
		<p class="text-muted">{m.history.intro}</p>
	</div>

	<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
	<nav class="flex flex-col gap-3" aria-label={m.history.filters}>
		<form method="get" action={resolve('history')} role="search">
			{#each f.types as t (t)}<input type="hidden" name="type" value={t} />{/each}
			{#if f.period !== 'all'}<input type="hidden" name="period" value={f.period} />{/if}
			{#if f.day}<input type="hidden" name="jour" value={f.day} />{/if}
			{#if !f.imports}<input type="hidden" name="imports" value="0" />{/if}
			<input
				type="search"
				name="q"
				value={f.q}
				placeholder={m.history.search}
				aria-label={m.history.search}
				class="field w-full sm:max-w-sm"
			/>
		</form>
		<div class="scroll-row" use:edgefade>
			<a
				href={href({ types: [] })}
				class={f.types.length ? 'chip' : 'chip-on'}
				aria-current={f.types.length ? undefined : 'page'}
				data-sveltekit-reset="false">{m.stats.allTypes}</a
			>
			{#each MEDIA_TYPES as t (t)}
				<a
					href={href({ types: toggleType(t) })}
					class={f.types.includes(t) ? 'chip-on' : 'chip'}
					aria-current={f.types.includes(t) ? 'true' : undefined}
					data-sveltekit-reset="false">{m.typePlural[t]}</a
				>
			{/each}
		</div>
		<div class="scroll-row" use:edgefade>
			{#each periods as p (p)}
				<a
					href={href({ period: !f.day && f.period === p ? 'all' : p })}
					class={!f.day && f.period === p ? 'chip-on' : 'chip'}
					aria-current={!f.day && f.period === p ? 'page' : undefined}
					data-sveltekit-reset="false">{periodLabel(p)}</a
				>
			{/each}
			{#if f.day}<span class="chip-on" aria-current="page">{heading(f.day)}</span>{/if}
			<a href={href({ imports: !f.imports })} class="chip" data-sveltekit-reset="false"
				>{f.imports ? m.history.hideImports : m.history.showImports}</a
			>
		</div>
	</nav>

	{#if data.rows.length}
		<ol class="flex flex-col">
			{#each data.rows as r, i (r.id)}
				{#if i === 0 || data.rows[i - 1].group !== r.group}
					<li class="pt-4 pb-2 first:pt-0">
						<h2 class="text-sm font-semibold text-muted first-letter:uppercase">
							{heading(r.group)}
						</h2>
					</li>
				{/if}
				{#if pending[r.id]}
					<li class="flex items-baseline gap-3 py-2 text-[13px] text-muted" aria-live="polite">
						<span class="truncate line-through">{r.title} · {label(r)}</span>
						<span class="shrink-0">{m.history.deleted}</span>
						<button
							type="button"
							class="shrink-0 cursor-pointer font-semibold text-accent hover:underline"
							onclick={() => undo(r.id)}>{m.history.undo}</button
						>
					</li>
				{:else}
					<li
						class="relative flex items-center gap-3 rounded-xl py-2"
						use:workmenu={{ work: workOf(r), ignore: 'button' }}
					>
						{#if r.kind === 'episode' && r.amount === 1 && r.toEpisode?.stillUrl}
							<div class="w-24 shrink-0">
								<EpisodeStill src={r.toEpisode.stillUrl} class="rounded-md" />
							</div>
						{:else}
							<Poster
								src={r.posterUrl}
								title={r.title}
								type={r.type}
								class="w-10 shrink-0 rounded-md"
							/>
						{/if}
						<div class="min-w-0 flex-1">
							<a
								href={mediaHref(r.mediaId)}
								onclick={() => browse(r.mediaId)}
								class="block truncate font-semibold text-ink no-underline after:absolute after:inset-0 hover:underline"
								>{r.title}</a
							>
							<p class="line-clamp-2 text-[13px] text-muted">
								{[
									label(r),
									r.score !== null && `★ ${toScale(r.score, scale)}/${scale}`,
									r.imported && m.history.imported
								]
									.filter(Boolean)
									.join(' · ')}
							</p>
							{#if menu === r.id}
								<p class="relative z-10 mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
									{#if r.kind === 'completed'}
										<button
											type="button"
											class="btn-ghost min-h-8 text-[13px]"
											onclick={() => {
												menu = null;
												editCompletion({ mediaId: r.mediaId, type: r.type, eventId: r.id });
											}}>{m.history.changeDate}</button
										>
									{:else}
										<button
											type="button"
											class="btn-ghost min-h-8 text-[13px] text-danger"
											onclick={() => forget(r)}>{m.history.delete}</button
										>
									{/if}
									<button
										type="button"
										class="btn-ghost min-h-8 text-[13px]"
										onclick={() => (menu = null)}>{m.history.cancel}</button
									>
								</p>
							{/if}
						</div>
						<button
							type="button"
							class="relative z-10 size-8 shrink-0 cursor-pointer self-start rounded-full text-muted hover:bg-line/50 hover:text-ink"
							aria-label={m.history.menu}
							aria-expanded={menu === r.id}
							onclick={() => (menu = menu === r.id ? null : r.id)}>⋯</button
						>
					</li>
				{/if}
			{/each}
		</ol>
		{#if data.next}
			<a
				href="{href({})}{href({}).includes('?') ? '&' : '?'}after={encodeURIComponent(data.next)}"
				class="btn-ghost self-start">{m.history.more}</a
			>
		{/if}
	{:else if filtered || data.older}
		<p class="text-muted">{m.history.nothingFound}</p>
	{:else}
		<EmptyState kind="history" title={m.history.emptyTitle} text={m.history.emptyText}>
			<button type="button" class="btn-accent" onclick={openSearch}>{m.startHere.search}</button>
		</EmptyState>
	{/if}
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</div>
