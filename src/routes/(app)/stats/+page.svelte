<script lang="ts">
	import { resolve } from '$app/paths';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { openSearch } from '#lib/search-ui.svelte.ts';
	import { page } from '$app/state';
	import ChallengeForm from '#lib/components/ChallengeForm.svelte';
	import ChallengeGoals from '#lib/components/ChallengeGoals.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import RatingHistogram from '#lib/components/RatingHistogram.svelte';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import { edgefade } from '#lib/edgefade.ts';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { MEDIA_TYPES, toScale, type MediaType } from '#lib/labels.ts';
	import type { PageProps } from './$types';
	import { genreName } from '#lib/genres.ts';
	import { statusName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import Bars from './Bars.svelte';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();

	// Yearly challenge (#81): the form folds away once goals are saved
	let editing = $state(false);
	const year = $derived(data.challengeYear);

	const s = $derived(data.stats);
	const f = $derived(s.filters);
	const scale = $derived(data.ratingScale);

	const bg: Record<MediaType, string> = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	};
	const tag = $derived(intlLocale[i18n.locale]);
	const nf = $derived(new Intl.NumberFormat(tag));
	const pf = $derived(new Intl.NumberFormat(tag, { style: 'percent' }));
	// Day and month keys are already Paris days: formatted at noon UTC, they stay the same day
	const fmt = (o: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(tag, { timeZone: 'UTC', ...o });
	const noon = (key: string) => new Date(`${key.length === 7 ? `${key}-01` : key}T12:00:00Z`);
	const dayLong = $derived(
		fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
	);
	const dayShort = $derived(fmt({ day: 'numeric', month: 'short' }));
	const monthShort = $derived(fmt({ month: 'short' }));
	const monthLong = $derived(fmt({ month: 'long', year: 'numeric' }));
	const weekdayShort = $derived(fmt({ weekday: 'short' }));
	// 1 January 2024 was a Monday
	const weekdays = $derived(
		Array.from({ length: 7 }, (_, i) => weekdayShort.format(noon(`2024-01-0${i + 1}`)))
	);

	const duration = (min: number) =>
		min < 60 ? `${nf.format(min)} min` : `${nf.format(Math.round(min / 60))} h`;
	const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

	// Filters live in the URL: types (several), period, and the month of the calendar
	type Period = typeof f.period;
	function href(p: { types?: MediaType[]; period?: Period; month?: string; day?: string }) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read once, not state
		const q = new URLSearchParams();
		for (const t of p.types ?? f.types) q.append('type', t);
		const period = p.period ?? f.period;
		if (period !== data.defaultPeriod) q.set('period', String(period));
		if (p.month) q.set('mois', p.month);
		if (p.day) q.set('jour', p.day);
		const defi = page.url.searchParams.get('defi');
		if (defi) q.set('defi', defi);
		return `${resolve('stats')}${q.size ? `?${q}` : ''}`;
	}
	const toggleType = (t: MediaType) => {
		const next = f.types.includes(t) ? f.types.filter((x) => x !== t) : [...f.types, t];
		return next.length === MEDIA_TYPES.length ? [] : next;
	};
	const thisYear = $derived(Number(data.today.slice(0, 4)));
	const periods = $derived<Period[]>([
		'all',
		'12m',
		'4w',
		...Array.from({ length: thisYear - s.firstYear + 1 }, (_, i) => thisYear - i)
	]);
	const periodLabel = (p: Period) => (typeof p === 'number' ? String(p) : m.stats.periods[p]);
	const shown = $derived(f.types.length ? f.types : MEDIA_TYPES);

	const totalMinutes = $derived(sum(s.totals.minutes));
	const totalCompleted = $derived(sum(s.totals.completed));
	const active = $derived(s.heatmap.some((d) => d.count));
	const empty = $derived(
		!active && !totalMinutes && !totalCompleted && !sum(s.totals.units) && !s.scores.length
	);
	const days = (n: number) => m.stats.dayCount(nf.format(n), n === 1);
	const tiles = $derived(
		[
			{
				value: duration(totalMinutes),
				label: m.stats.screen,
				hint: totalMinutes >= 1440 ? m.stats.days(nf.format(Math.round(totalMinutes / 1440))) : ''
			},
			{ value: nf.format(totalCompleted), label: m.stats.completed, hint: '' },
			{ value: nf.format(s.totals.units.episode), label: m.stats.episodes, hint: '' },
			{
				value: nf.format(s.totals.units.chapter),
				label: m.stats.chapters,
				hint: s.totals.units.pages ? m.stats.pages(nf.format(s.totals.units.pages)) : ''
			},
			{ value: days(s.streaks.longest), label: m.stats.longest, hint: '' },
			s.streaks.current !== null && {
				value: days(s.streaks.current),
				label: m.stats.current,
				hint: ''
			}
		].filter((t) => !!t)
	);

	// Heatmap: one column per week, Monday on top
	const heatColumns = $derived.by(() => {
		const lead = (noon(s.heatmap[0]?.day ?? data.today).getUTCDay() + 6) % 7;
		const cells = [...Array<null>(lead).fill(null), ...s.heatmap];
		return Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) =>
			cells.slice(i * 7, i * 7 + 7)
		);
	});
	const heatMax = $derived(Math.max(1, ...s.heatmap.map((d) => d.count)));
	const LEVELS = ['bg-surface-2', 'bg-accent/25', 'bg-accent/50', 'bg-accent/75', 'bg-accent'];
	const level = (n: number) => LEVELS[n && Math.ceil((n / heatMax) * 4)];
	// The latest weeks are the ones to see: start scrolled to the end
	const scrollEnd = (node: HTMLElement) => {
		node.scrollLeft = node.scrollWidth;
	};

	// Month calendar, with the selected day's events under it
	const month = $derived(f.month ?? data.thisMonth);
	const shiftMonth = (mo: string, d: number) =>
		new Date(Date.UTC(+mo.slice(0, 4), +mo.slice(5) - 1 + d, 1)).toISOString().slice(0, 7);
	const monthCells = $derived.by(() => {
		const lead = (noon(month).getUTCDay() + 6) % 7;
		const n = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
		return [
			...Array<null>(lead).fill(null),
			...Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
		];
	});
	const selected = $derived.by(() => {
		const asked = page.url.searchParams.get('jour');
		if (asked?.startsWith(month)) return asked;
		if (s.calendar[data.today] && data.today.startsWith(month)) return data.today;
		return Object.keys(s.calendar).sort().at(-1) ?? null;
	});
	type Event = (typeof s.calendar)[string]['events'][number];
	function eventLabel(e: Event) {
		const n = e.amount ?? 0;
		if (e.kind === 'episode' && e.episodeNumber !== null) {
			if (e.seasonNumber === null) return m.episode.absolute(e.episodeNumber);
			if (e.seasonNumber === 0) return m.episode.special(e.episodeNumber);
			return m.episode.season(e.seasonNumber, e.episodeNumber);
		}
		if (e.kind === 'episode') return m.stats.episodeCount(n);
		if (e.kind === 'chapter') return m.stats.chapterCount(n);
		if (e.kind === 'pages') return m.stats.pageCount(n);
		if (e.kind === 'volume') return m.media.volumes(n);
		if (e.kind === 'started') return m.media.started;
		if (e.kind === 'completed') return statusName(m, 'completed', e.type);
		if (e.kind === 'rated') return m.media.rated(`${toScale(n, scale)}/${scale}`);
		return m.media.statusChanged;
	}

	// Charts
	const typeSeries = $derived(shown.map((t) => ({ key: t, class: bg[t], label: m.typePlural[t] })));
	let weekView = $state<'time' | 'units'>('time');
	let monthView = $state<'done' | 'time'>('done');
	const weekBars = $derived(
		s.weeks.map((w) => ({
			key: w.week,
			label: dayShort.format(noon(w.week)).replace('.', ''),
			title: dayLong.format(noon(w.week)),
			values: weekView === 'time' ? w.minutes : w.units
		}))
	);
	const monthBars = $derived(
		s.months.map((mo) => ({
			key: mo.month,
			label: monthShort.format(noon(mo.month)).replace('.', ''),
			title: monthLong.format(noon(mo.month)),
			values: monthView === 'time' ? mo.minutes : mo.completed
		}))
	);
	const one = [{ key: 'n', class: 'bg-accent' }];
	const dowBars = $derived(
		s.dow.map((n, i) => ({ key: String(i), label: weekdays[i], title: weekdays[i], values: { n } }))
	);
	const hourBars = $derived(
		s.hours.map((n, h) => ({ key: String(h), label: `${h}h`, title: `${h}h`, values: { n } }))
	);

	// Scores: the media page's histogram, on the user's scale
	const ratings = $derived.by(() => {
		const buckets = Array<number>(10).fill(0);
		let count = 0;
		let total = 0;
		for (const r of s.scores) {
			buckets[Math.min(9, Math.floor(r.score / 10))] += r.count;
			count += r.count;
			total += r.score * r.count;
		}
		return { buckets, count, average: count ? total / count : null };
	});
	const genreMax = $derived(Math.max(1, ...s.genres.map((g) => g.count)));
</script>

<svelte:head><title>{m.nav.stats} · Vulu</title></svelte:head>

{#snippet toggle<T extends string>(
	value: T,
	options: [T, string][],
	set: (v: T) => void,
	label: string
)}
	<div
		class="flex gap-1 rounded-full border border-line p-0.5 text-[13px]"
		role="group"
		aria-label={label}
	>
		{#each options as [key, text] (key)}
			<button
				type="button"
				aria-pressed={value === key}
				onclick={() => set(key)}
				class="min-h-8 cursor-pointer rounded-full px-3 font-semibold {value === key
					? 'bg-ink text-bg'
					: 'text-muted hover:text-ink'}">{text}</button
			>
		{/each}
	</div>
{/snippet}

{#snippet legend()}
	{#if shown.length > 1}
		<ul class="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted" aria-hidden="true">
			{#each shown as t (t)}
				<li class="flex items-center gap-1.5">
					<span class="size-2.5 rounded-sm {bg[t]}"></span>{m.typePlural[t]}
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

<div class="flex flex-col gap-9">
	<h1 class="sr-only">{m.nav.stats}</h1>

	<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="challenge-title">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 id="challenge-title" class="h2">{m.challenge.title(year)}</h2>
			{#if data.challengeYears.length > 1}
				<nav class="flex gap-2" aria-label={m.challenge.title(year)}>
					{#each data.challengeYears as y (y)}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
						<a
							href="{resolve('stats')}?defi={y}"
							class={y === year ? 'chip-on' : 'chip'}
							aria-current={y === year ? 'page' : undefined}
							data-sveltekit-reset="false">{y}</a
						>
					{/each}
				</nav>
			{/if}
		</div>
		{#if data.challenge.length}
			<ChallengeGoals goals={data.challenge} />
		{:else}
			<p class="text-sm text-muted">{m.challenge.intro}</p>
		{/if}
		{#if editing}
			<ChallengeForm
				{year}
				goals={data.challenge}
				error={form?.challengeError}
				onsaved={() => (editing = false)}
				oncancel={() => (editing = false)}
			/>
		{:else if !data.challenge.length}
			<!-- No goal yet: folded, so the stats come first on phones (#177); works without JS -->
			<details class="group" open={!!form?.challengeError}>
				<summary class="btn-ghost w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden"
					>{m.challenge.set}</summary
				>
				<div class="pt-4">
					<ChallengeForm {year} goals={data.challenge} error={form?.challengeError} />
				</div>
			</details>
		{:else}
			<div class="flex flex-wrap gap-3">
				<button type="button" class="btn-ghost" onclick={() => (editing = true)}
					>{m.challenge.change}</button
				>
				{#if page.data.user}<ShareButton
						title={m.challenge.title(year)}
						path={`/u/${page.data.user.username}?defi=${year}`}
					/>{/if}
			</div>
		{/if}
	</section>

	<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
	<nav class="flex flex-col gap-3" aria-label={m.stats.filters}>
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
					data-sveltekit-reset="false"
					><span class="size-2.5 rounded-sm {bg[t]}" aria-hidden="true"></span>{m.typePlural[t]}</a
				>
			{/each}
		</div>
		<div class="scroll-row" use:edgefade>
			{#each periods as p (p)}
				<a
					href={href({ period: f.period === p ? data.defaultPeriod : p })}
					class={f.period === p ? 'chip-on' : 'chip'}
					aria-current={f.period === p ? 'page' : undefined}
					data-sveltekit-reset="false">{periodLabel(p)}</a
				>
			{/each}
		</div>
	</nav>

	{#if data.undated}
		<section
			class="flex flex-wrap items-center justify-between gap-3 card p-4"
			aria-labelledby="undated-title"
		>
			<div class="flex min-w-0 flex-[1_1_240px] flex-col gap-0.5">
				<h2 id="undated-title" class="text-sm font-semibold">{m.stats.undated(data.undated)}</h2>
				<p class="text-[13px] text-muted">
					{f.period === 'all' ? m.stats.undatedHere : m.stats.undatedOut}
				</p>
			</div>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
			<a
				href="{resolve('library/dates')}{f.types.length
					? `?${new URLSearchParams(f.types.map((t) => ['type', t]))}`
					: ''}"
				class="btn-ghost min-h-9 rounded-lg px-3 text-[13px]">{m.stats.addDates}</a
			>
		</section>
	{/if}

	{#if empty && (f.types.length || f.period !== data.defaultPeriod)}
		<p class="text-muted">{m.stats.emptyPeriod}</p>
	{:else if empty}
		<EmptyState kind="stats" title={m.empty.statsTitle} text={m.stats.empty}>
			<button type="button" class="btn-accent" onclick={openSearch}>{m.startHere.search}</button>
			<a href={resolve('import')} class="btn-ghost">{m.startHere.import}</a>
		</EmptyState>
	{:else}
		<ul class="grid grid-cols-2 gap-4 lg:grid-cols-3">
			{#each tiles as t (t.label)}
				<li class="flex flex-col gap-1 card p-5 max-sm:p-4">
					<span
						class="font-display text-[28px] leading-none font-extrabold tabular-nums sm:text-[34px]"
						>{t.value}</span
					>
					<span class="text-sm text-muted">{t.label}</span>
					{#if t.hint}<span class="text-[13px] text-muted">{t.hint}</span>{/if}
				</li>
			{/each}
		</ul>

		<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="activity-title">
			<h2 id="activity-title" class="h2">{m.stats.activity}</h2>
			<div
				class="-mx-5 [scrollbar-width:thin] overflow-x-auto px-5 pb-1"
				use:scrollEnd
				use:edgefade
			>
				<div class="flex w-max gap-[3px] pt-5">
					{#each heatColumns as column, i (i)}
						{@const first = column.find((c) => c?.day.endsWith('-01'))}
						<div class="relative flex flex-col gap-[3px]">
							{#if first}<span
									class="absolute -top-5 left-0 text-[11px] whitespace-nowrap text-muted"
									aria-hidden="true">{monthShort.format(noon(first.day)).replace('.', '')}</span
								>{/if}
							{#each column as c, j (c?.day ?? `pad-${j}`)}
								{#if !c}
									<span class="size-3"></span>
								{:else if c.count}
									<a
										href="{href({ month: c.day.slice(0, 7), day: c.day })}#calendar-title"
										class="size-3 rounded-[3px] {level(c.count)} hover:outline-2 hover:outline-ink"
										title={m.stats.dayLine(dayLong.format(noon(c.day)), c.count)}
										aria-label={m.stats.dayLine(dayLong.format(noon(c.day)), c.count)}
									></a>
								{:else}
									<span
										class="size-3 rounded-[3px] {level(0)}"
										title={m.stats.dayLine(dayLong.format(noon(c.day)), 0)}
									></span>
								{/if}
							{/each}
						</div>
					{/each}
				</div>
			</div>
			<div class="flex items-center justify-end gap-1 text-[11px] text-muted" aria-hidden="true">
				{m.stats.less}
				{#each LEVELS as l (l)}<span class="size-3 rounded-[3px] {l}"></span>{/each}
				{m.stats.more}
			</div>
		</section>

		<section
			class="grid grid-cols-[minmax(0,1fr)] items-start gap-5 card p-5 max-sm:p-4 lg:grid-cols-[minmax(0,26rem)_1fr]"
			aria-labelledby="calendar-title"
		>
			<div class="flex flex-col gap-4">
				<div class="flex items-center justify-between gap-3">
					<h2 id="calendar-title" class="h2 first-letter:uppercase">
						{monthLong.format(noon(month))}
					</h2>
					<div class="flex gap-1">
						<a
							href={href({ month: shiftMonth(month, -1) })}
							class="btn-ghost size-10 rounded-full px-0"
							aria-label={m.stats.prevMonth}
							data-sveltekit-reset="false">‹</a
						>
						{#if month < data.thisMonth}
							<a
								href={href({ month: shiftMonth(month, 1) })}
								class="btn-ghost size-10 rounded-full px-0"
								aria-label={m.stats.nextMonth}
								data-sveltekit-reset="false">›</a
							>
						{/if}
					</div>
				</div>
				<div class="grid grid-cols-7 gap-1 text-center text-[11px] text-muted" aria-hidden="true">
					{#each weekdays as w (w)}<span>{w}</span>{/each}
				</div>
				<ol class="grid grid-cols-7 gap-1">
					{#each monthCells as d, i (d ?? `pad-${i}`)}
						{#if !d}
							<li aria-hidden="true"></li>
						{:else}
							{@const day = s.calendar[d]}
							<li>
								<a
									href={href({ month, day: d })}
									data-sveltekit-reset="false"
									data-sveltekit-replacestate
									aria-current={selected === d ? 'date' : undefined}
									aria-label={m.stats.dayLine(dayLong.format(noon(d)), day?.events.length ?? 0)}
									class="relative flex aspect-[2/3] flex-col overflow-hidden rounded-lg border text-ink no-underline {selected ===
									d
										? 'border-ink'
										: 'border-line hover:border-muted'} {day ? '' : 'bg-surface-2/50'}"
								>
									{#if day}
										<Poster
											src={day.posters[0].posterUrl}
											title={day.posters[0].title}
											class="absolute inset-0 size-full rounded-none object-cover"
										/>
										{#if day.posters.length > 1}<span
												class="absolute right-0.5 bottom-0.5 rounded-full bg-bg/85 px-1.5 text-[10px] font-semibold"
												>+{day.posters.length - 1}</span
											>{/if}
									{/if}
									<span
										class="relative m-0.5 self-start rounded-full px-1 text-[11px] font-semibold tabular-nums {day
											? 'bg-bg/85'
											: 'text-muted'} {d === data.today ? 'text-accent-ink' : ''}"
										>{+d.slice(8)}</span
									>
								</a>
							</li>
						{/if}
					{/each}
				</ol>
			</div>
			<div aria-live="polite">
				{#if selected && s.calendar[selected]}
					<h3 class="mb-2 text-sm font-semibold first-letter:uppercase lg:mt-2.5">
						{dayLong.format(noon(selected))}
					</h3>
					<ul class="flex flex-col gap-2">
						{#each s.calendar[selected].events as e, i (i)}
							<li class="flex items-center gap-3" use:workmenu={{ work: workOf(e) }}>
								<Poster src={e.posterUrl} title={e.title} type={e.type} class="w-9 rounded-md" />
								<div class="min-w-0 flex-1">
									<a
										href={resolve('/(app)/media/[id]', { id: String(e.mediaId) })}
										class="block truncate font-semibold text-ink no-underline hover:underline"
										>{e.title}</a
									>
									<p class="text-[13px] text-muted">
										{eventLabel(e)}{e.minutes ? ` · ${duration(e.minutes)}` : ''}
									</p>
								</div>
								<span class="text-[13px] text-muted tabular-nums">{e.time}</span>
							</li>
						{/each}
					</ul>
					<a
						href="{resolve('history')}?jour={selected}"
						class="mt-3 inline-block text-[13px] font-semibold text-accent hover:underline"
						>{m.stats.seeDay}</a
					>
				{:else}
					<p class="text-sm text-muted">{selected ? m.stats.nothingThatDay : m.stats.pickDay}</p>
				{/if}
			</div>
		</section>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->

		<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="weeks-title">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<h2 id="weeks-title" class="h2">{m.stats.perWeek}</h2>
				{@render toggle(
					weekView,
					[
						['time', m.stats.time],
						['units', m.stats.units]
					],
					(v) => (weekView = v),
					m.stats.perWeek
				)}
			</div>
			{@render legend()}
			<Bars
				bars={weekBars}
				series={typeSeries}
				format={weekView === 'time' ? duration : nf.format}
			/>
		</section>

		<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="months-title">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<h2 id="months-title" class="h2">{m.stats.perMonth}</h2>
				{@render toggle(
					monthView,
					[
						['done', m.stats.done],
						['time', m.stats.time]
					],
					(v) => (monthView = v),
					m.stats.perMonth
				)}
			</div>
			{@render legend()}
			<Bars
				bars={monthBars}
				series={typeSeries}
				format={monthView === 'time' ? duration : nf.format}
			/>
		</section>

		<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="types-title">
			<h2 id="types-title" class="h2">{m.stats.byType}</h2>
			{#each [{ label: m.stats.shareTime, values: s.totals.minutes, total: totalMinutes }, { label: m.stats.shareCompleted, values: s.totals.completed, total: totalCompleted }] as share (share.label)}
				<div class="flex flex-col gap-1.5">
					<p class="text-[13px] text-muted">{share.label}</p>
					<div class="flex h-3 gap-px overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
						{#each shown as t (t)}
							{#if share.values[t]}<span class={bg[t]} style:flex-grow={share.values[t]}
								></span>{/if}
						{/each}
					</div>
				</div>
			{/each}
			<table class="w-full text-sm">
				<thead class="text-left text-muted">
					<tr class="border-b border-line">
						<th class="py-2 font-medium">{m.stats.type}</th>
						<th class="py-2 text-right font-medium">{m.stats.done}</th>
						<th class="py-2 text-right font-medium">{m.stats.time}</th>
					</tr>
				</thead>
				<tbody>
					{#each shown as t (t)}
						<tr class="border-b border-line">
							<td class="py-2.5">
								<span class="mr-2 inline-block size-2.5 rounded-sm {bg[t]}"></span>{m.typePlural[t]}
							</td>
							<td class="py-2.5 text-right tabular-nums"
								>{nf.format(
									s.totals.completed[t]
								)}{#if totalCompleted && s.totals.completed[t]}<span class="ml-1.5 text-muted"
										>{pf.format(s.totals.completed[t] / totalCompleted)}</span
									>{/if}</td
							>
							<td class="py-2.5 text-right text-muted tabular-nums"
								>{s.totals.minutes[t]
									? duration(s.totals.minutes[t])
									: '—'}{#if totalMinutes && s.totals.minutes[t]}<span class="ml-1.5"
										>{pf.format(s.totals.minutes[t] / totalMinutes)}</span
									>{/if}</td
							>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>

		<div class="grid grid-cols-1 gap-9 lg:grid-cols-2">
			<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="scores-title">
				<h2 id="scores-title" class="h2">{m.stats.scores}</h2>
				{#if ratings.count}
					<RatingHistogram {...ratings} {scale} />
				{:else}
					<p class="text-sm text-muted">{m.stats.noScores}</p>
				{/if}
			</section>

			<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="genres-title">
				<h2 id="genres-title" class="h2">{m.stats.genres}</h2>
				{#if s.genres.length}
					<ol class="flex flex-col gap-2">
						{#each s.genres as g (g.name)}
							<li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-sm">
								<span class="truncate">{genreName(g.name, i18n.locale)}</span>
								<span class="h-2 rounded-full bg-surface-2" aria-hidden="true"
									><span
										class="block h-full rounded-full bg-accent"
										style:width="{(g.count / genreMax) * 100}%"
									></span></span
								>
								<span class="text-[13px] text-muted tabular-nums">{m.stats.works(g.count)}</span>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="text-sm text-muted">{m.stats.emptyPeriod}</p>
				{/if}
			</section>

			<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="dow-title">
				<h2 id="dow-title" class="h2">{m.stats.weekdays}</h2>
				<Bars bars={dowBars} series={one} format={nf.format} height="h-32" />
			</section>

			<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="hours-title">
				<h2 id="hours-title" class="h2">{m.stats.hours}</h2>
				<Bars bars={hourBars} series={one} format={nf.format} height="h-32" />
			</section>
		</div>
	{/if}
</div>
