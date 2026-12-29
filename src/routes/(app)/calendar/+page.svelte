<script lang="ts">
	import { resolve } from '$app/paths';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import SignUpPrompt from '#lib/components/SignUpPrompt.svelte';
	import { openSearch } from '#lib/search-ui.svelte.ts';
	import Poster from '#lib/components/Poster.svelte';
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import type { PlaceUndo } from '#lib/book-progress.ts';
	import { askRating } from '#lib/rating.svelte.ts';
	import { askSeenWhen } from '#lib/seen-when.svelte.ts';
	import type { EpisodeToRate } from '#lib/server/episodes.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';
	import { remember, undoable, undoLast } from '#lib/undo.svelte.ts';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import { edgefade } from '#lib/edgefade.ts';
	import type { MediaType } from '#lib/labels.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();

	// "Seen" on a release out: shown at once, undone from the same place for a few seconds
	type Item = PageProps['data']['days'] extends infer D
		? NonNullable<D> extends { items: (infer I)[] }[]
			? I
			: never
		: never;
	let pending = $state<number | null>(null);
	async function markSeen(item: Item) {
		const { entryId, to, progress } = item.mark!;
		const when = await askSeenWhen(item.type, to === null ? null : to - progress);
		if (!when) return;
		pending = entryId;
		try {
			const res = await postAction('?/seen', { entryId, to: to ?? 0, ...when });
			const result = deserialize(await res.text());
			if (result.type !== 'success') throw new Error('seen');
			const change = result.data as {
				completed: boolean;
				score: number | null;
				episode: EpisodeToRate | null;
				undo?: PlaceUndo;
			};
			const target = {
				mediaId: item.mediaId,
				title: item.mediaTitle,
				type: item.type,
				posterUrl: item.posterUrl
			};
			if (change.completed) askRating(target, change.score);
			else if (change.episode) askRating({ ...target, episode: change.episode }, null);
			remember({ id: entryId, mediaId: item.mediaId }, change.undo);
			done();
			await invalidateAll();
		} catch {
			toastError(m.home.progressFailed);
		}
		pending = null;
	}
	// Late releases: one just marked keeps its row while it can be undone, so nothing jumps
	let lateBefore: Item[] = [];
	const late = $derived.by(() => {
		const now = data.view === 'list' ? (data.late as Item[]) : [];
		const rows = [
			...now,
			...lateBefore.filter(
				(b) => undoable(b.mark!.entryId) && !now.some((n) => n.mediaId === b.mediaId)
			)
		].sort((a, b) => a.dayKey.localeCompare(b.dayKey) || a.mediaId - b.mediaId);
		lateBefore = rows;
		return rows;
	});

	const base = resolve('calendar');
	const monthHref = (month?: string) => `${base}?view=month${month ? `&month=${month}` : ''}`;
	const seg = (active: boolean) =>
		`flex h-10 items-center gap-2 rounded-[10px] px-4 text-sm font-semibold no-underline ${active ? 'bg-ink text-bg' : 'text-muted hover:text-ink'}`;
	const dot: Record<MediaType, string> = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	};

	/** " · Title", unless the member hides the titles of episodes not seen (#125). */
	const title = (item: Item) =>
		item.episodeTitle && (data.spoilers !== 'titles' || item.mark?.seen)
			? ` · ${item.episodeTitle}`
			: '';

	// Month view: the selected day defaults to today, else the first day with episodes.
	let picked = $state<string | null>(null);
	const cells = $derived(data.view === 'month' ? data.cells : []);
	const selected = $derived(
		cells.find((c) => c.key === picked) ??
			cells.find((c) => c.key === data.today) ??
			cells.find((c) => c.items.length) ??
			cells.find((c) => c.inMonth)
	);
</script>

<svelte:head><title>{m.nav.calendar} · Vulu</title></svelte:head>

<div class="flex flex-col gap-7">
	<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
		<div>
			<h1 class="sr-only">{m.nav.calendar}</h1>
			<p class="text-muted">{data.signedOut ? m.calendar.publicIntro : m.calendar.intro}</p>
			{#if !data.signedOut}
				<a
					href="{resolve('settings/notifications')}#calendar"
					class="w-fit text-sm text-muted underline underline-offset-4 hover:text-ink"
					>{m.ical.link}</a
				>
			{/if}
		</div>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- built on resolve('calendar') -->
		{#if !data.signedOut}<nav
				aria-label={m.calendar.view}
				class="flex gap-1 card rounded-[14px] p-1"
			>
				<a
					href={base}
					class={seg(data.view === 'list')}
					aria-current={data.view === 'list' ? 'page' : undefined}
				>
					<svg
						aria-hidden="true"
						width="18"
						height="18"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"></path></svg
					>
					{m.calendar.list}
				</a>
				<a
					href={monthHref()}
					class={seg(data.view === 'month')}
					aria-current={data.view === 'month' ? 'page' : undefined}
				>
					<svg
						aria-hidden="true"
						width="18"
						height="18"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						><rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M3 10h18M8 3v4M16 3v4"
						></path></svg
					>
					{m.calendar.month}
				</a>
			</nav>{/if}
	</div>

	{#if data.signedOut}
		<SignUpPrompt title={m.prompt.calendar} text={m.prompt.calendarText} />
	{/if}

	{#if data.view === 'list'}
		{#if late.length}
			<section aria-labelledby="late" class="flex max-w-3xl flex-col gap-1">
				<h2 id="late" class="h2">{m.calendar.late}</h2>
				<ul class="flex flex-col divide-y divide-line">
					{#each late as item (item.mediaId)}
						<li
							class="flex items-center gap-3 py-2.5"
							use:workmenu={{ work: workOf({ ...item, title: item.mediaTitle }) }}
						>
							<Poster src={item.posterUrl} title={item.mediaTitle} class="w-11 rounded-lg" />
							<div class="min-w-0 flex-1">
								<a
									href={resolve('/(app)/media/[id]', { id: String(item.mediaId) })}
									class="text-base font-semibold text-ink no-underline hover:underline"
									>{item.mediaTitle}</a
								>
								<p class="text-[13px] text-muted">
									{item.episode}{title(item)} · {item.day}
								</p>
							</div>
							{@render seenButton(item)}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		{#if data.days.length}
			<!-- The days ahead with releases at a glance, a dot per type; a tap jumps to the day -->
			<nav aria-label={m.calendar.days} class="scroll-row max-w-3xl" use:edgefade>
				{#each data.days as day (day.key)}
					{@const [weekday, dayNumber] = day.label.split(' ')}
					{@const types = [...new Set(day.items.map((e) => e.type))].slice(0, 3)}
					<a
						href="#day-{day.key}"
						class="flex w-14 flex-col items-center gap-1 rounded-2xl border py-2 no-underline {day.key ===
						data.today
							? 'border-accent bg-accent text-on-accent'
							: 'border-line bg-surface text-ink hover:border-muted'}"
					>
						<span class="text-[11px] font-semibold opacity-80">{weekday.slice(0, 3)}</span>
						<span class="font-display text-lg leading-none font-extrabold">{dayNumber}</span>
						<span class="flex h-1.5 gap-0.5" aria-hidden="true">
							{#each types as t (t)}<span
									class="size-1.5 rounded-full {day.key === data.today ? 'bg-on-accent' : dot[t]}"
								></span>{/each}
						</span>
					</a>
				{/each}
			</nav>
			<ol class="flex max-w-3xl flex-col gap-7">
				{#each data.days as day, i (day.key)}
					{@const [weekday, dayNumber, month] = day.label.split(' ')}
					<li
						class="flex scroll-mt-24 flex-wrap gap-x-6 gap-y-3"
						id="day-{day.key}"
						aria-labelledby="day-title-{day.key}"
					>
						<!-- Phones: one line above the day's releases; wider: a column beside them -->
						<h2
							id="day-title-{day.key}"
							class="flex w-full items-baseline gap-1.5 sm:block sm:w-24 sm:shrink-0"
						>
							<span class="block eyebrow {i === 0 ? 'text-accent-ink' : ''}">{weekday}</span>
							<span
								class="block font-display leading-none font-bold max-sm:text-sm max-sm:font-semibold sm:text-[40px]"
								>{dayNumber}</span
							>
							<span class="block text-[13px] font-normal text-muted">{month}</span>
						</h2>
						<ul class="flex min-w-0 flex-[1_1_400px] flex-col">
							{#each day.items as item (item.key)}
								<!-- A timeline: the time, a dot of the type's colour on the line, the work -->
								<li
									class="flex items-stretch gap-3"
									use:workmenu={{ work: workOf({ ...item, title: item.mediaTitle }) }}
								>
									<span
										class="w-12 shrink-0 pt-4 text-right font-display text-[15px] font-bold tabular-nums"
										>{item.time ?? ''}</span
									>
									<span aria-hidden="true" class="relative w-0.5 shrink-0 bg-line">
										<span
											class="absolute top-5.5 -left-1 size-2.5 rounded-full ring-4 ring-bg {dot[
												item.type
											]}"
										></span>
									</span>
									<div class="flex min-w-0 flex-1 items-center gap-3 py-2">
										<Poster src={item.posterUrl} title={item.mediaTitle} class="w-11 rounded-lg" />
										<div class="min-w-0 flex-1">
											<a
												href={resolve('/(app)/media/[id]', { id: String(item.mediaId) })}
												class="text-base font-semibold text-ink no-underline hover:underline"
												>{item.mediaTitle}</a
											>
											<p class="text-[13px] text-muted">
												{item.episode}{title(item)} · {m.type[item.type]}
											</p>
										</div>
										{@render seenButton(item)}
									</div>
								</li>
							{/each}
						</ul>
					</li>
				{/each}
			</ol>
		{:else if data.signedOut}
			<p class="text-muted">{m.calendar.publicEmpty}</p>
		{:else if late.length}
			<p class="max-w-3xl text-muted">{m.calendar.nothingAhead(data.horizon)}</p>
		{:else}
			<EmptyState
				kind="calendar"
				title={m.empty.calendarTitle}
				text={m.calendar.empty(data.horizon)}
			>
				<button type="button" class="btn-accent" onclick={openSearch}>{m.empty.addAiring}</button>
				<a href="{resolve('/(app)')}#trending" class="btn-ghost">{m.startHere.trending}</a>
			</EmptyState>
		{/if}
	{:else}
		<div class="flex flex-wrap items-start gap-6">
			<section
				aria-labelledby="month-title"
				class="flex min-w-0 flex-[999_1_640px] flex-col gap-3.5"
			>
				<div class="flex items-center gap-2">
					<h2
						id="month-title"
						class="mr-auto font-display text-[28px] font-bold tracking-tight first-letter:uppercase"
					>
						{data.title}
					</h2>
					{#if !data.isCurrent}<a href={monthHref()} class="btn-ghost bg-transparent text-sm"
							>{m.home.today}</a
						>{/if}
					<a
						href={monthHref(data.prev)}
						class="btn-ghost w-11 bg-transparent px-0"
						aria-label={m.calendar.prev}
					>
						<svg
							aria-hidden="true"
							width="18"
							height="18"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"><path d="m15 18-6-6 6-6"></path></svg
						>
					</a>
					<a
						href={monthHref(data.next)}
						class="btn-ghost w-11 bg-transparent px-0"
						aria-label={m.calendar.next}
					>
						<svg
							aria-hidden="true"
							width="18"
							height="18"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"><path d="m9 18 6-6-6-6"></path></svg
						>
					</a>
				</div>
				<div class="overflow-x-auto">
					<div class="grid min-w-160 grid-cols-7 gap-1.5">
						{#each m.calendar.weekdays as w (w)}
							<span aria-hidden="true" class="px-2 text-xs eyebrow">{w}</span>
						{/each}
						{#each data.cells as c (c.key)}
							{#if c.inMonth}
								<button
									type="button"
									onclick={() => (picked = c.key)}
									aria-pressed={selected?.key === c.key}
									aria-label={m.calendar.day(c.label, c.items.length)}
									class="flex min-h-28 cursor-pointer flex-col items-start gap-1 rounded-xl bg-surface p-2 text-left {selected?.key ===
									c.key
										? 'border-2 border-accent'
										: 'border border-line hover:border-muted'}"
								>
									<span
										class="inline-flex h-7 items-center text-sm font-semibold {c.key === data.today
											? 'w-7 justify-center rounded-full bg-accent font-bold text-on-accent'
											: c.key < data.today
												? 'px-1 text-muted'
												: 'px-1'}">{c.day}</span
									>
									{#each c.items.slice(0, 2) as e (e.key)}
										<span
											class="flex w-full items-center gap-1.5 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs"
										>
											<span aria-hidden="true" class="size-1.75 shrink-0 rounded-full {dot[e.type]}"
											></span>
											<span class="truncate">{e.mediaTitle} {e.episode}</span>
										</span>
									{/each}
									{#if c.items.length > 2}<span class="pl-1.5 text-xs text-muted"
											>+{c.items.length - 2}</span
										>{/if}
								</button>
							{:else}
								<span
									aria-hidden="true"
									class="min-h-28 rounded-xl border border-line p-2 text-sm opacity-35"
									>{c.day}</span
								>
							{/if}
						{/each}
					</div>
				</div>
			</section>

			{#if selected}
				<aside
					aria-labelledby="day-title"
					aria-live="polite"
					class="flex flex-[1_1_280px] flex-col gap-3.5 card rounded-[20px] p-5 max-sm:p-4"
				>
					<h2 id="day-title" class="font-display text-[26px] font-bold first-letter:uppercase">
						{selected.label}
					</h2>
					{#if selected.items.length}
						<ul class="flex flex-col gap-2.5">
							{#each selected.items as item (item.key)}
								<li
									class="flex items-center gap-3"
									use:workmenu={{ work: workOf({ ...item, title: item.mediaTitle }) }}
								>
									<Poster src={item.posterUrl} title={item.mediaTitle} class="w-10 rounded-lg" />
									<div class="min-w-0 flex-1">
										<a
											href={resolve('/(app)/media/[id]', { id: String(item.mediaId) })}
											class="font-semibold text-ink no-underline hover:underline"
											>{item.mediaTitle}</a
										>
										<p class="text-[13px] text-muted">
											{item.episode} · {m.type[item.type]}
										</p>
									</div>
									{#if item.mark}{@render seenButton(item)}{:else if item.time}<span
											class="font-semibold tabular-nums">{item.time}</span
										>{/if}
								</li>
							{/each}
						</ul>
					{:else}
						<p class="text-muted">{m.calendar.nothing}</p>
					{/if}
				</aside>
			{/if}
		</div>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{/if}
</div>

{#snippet seenButton(item: Item)}
	{#if item.mark}
		{#if undoable(item.mark.entryId)}
			<button
				type="button"
				class="btn-ghost shrink-0 text-sm"
				aria-label={m.home.undoLabel(item.mediaTitle)}
				onclick={() => undoLast()}>{m.common.undo}</button
			>
		{:else if item.mark.seen}
			<span class="shrink-0 text-[13px] font-semibold text-success">✓ {m.calendar.seen}</span>
		{:else}
			<button
				type="button"
				class="btn-accent shrink-0 text-sm"
				disabled={pending === item.mark.entryId}
				aria-busy={pending === item.mark.entryId}
				aria-label={m.calendar.markSeen(item.mediaTitle, item.episode)}
				onclick={() => markSeen(item)}>{m.calendar.seen}</button
			>
		{/if}
	{/if}
{/snippet}
