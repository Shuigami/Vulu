<script lang="ts">
	import { blankOnError } from '#lib/img.ts';
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import { resolve } from '$app/paths';
	import Meta from '#lib/components/Meta.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { MEDIA_TYPES, toScale, type MediaType } from '#lib/labels.ts';
	import type { PageProps } from './$types';
	import { genreName } from '#lib/genres.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();
	const r = $derived(data.recap);
	const name = $derived(data.owner.name);
	const scale = $derived(data.ratingScale);
	const path = $derived(`/u/${data.owner.username}/recap`);
	// A different URL once open, so previews cached during the teaser are not reused
	const storyHref = $derived(
		`${resolve('/(app)/u/[username]/recap/card.png', { username: data.owner.username })}?format=story${data.preview ? '&apercu' : ''}`
	);
	const cardQuery = $derived(data.preview ? '?apercu' : r ? '?v=open' : '');

	// Countdown to the release, ticking every second (server time is the reference)
	let now = $state(Date.now());
	onMount(() => {
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});
	const left = $derived(Math.max(0, Date.parse(data.release) - now));
	const countdown = $derived([
		{ value: Math.floor(left / 86_400_000), label: m.recapPage.days },
		{ value: Math.floor(left / 3_600_000) % 24, label: m.cards.hours },
		{ value: Math.floor(left / 60_000) % 60, label: 'min' },
		{ value: Math.floor(left / 1000) % 60, label: 's' }
	]);

	const month = (m: number) =>
		new Intl.DateTimeFormat(intlLocale[i18n.locale], { month: 'long' }).format(
			new Date(2026, m - 1, 15)
		);
	const hoursByType = $derived(
		r ? MEDIA_TYPES.filter((t) => r.minutes[t] > 0).map((t) => ({ t, h: r.minutes[t] / 60 })) : []
	);
	const completedTotal = $derived(r ? MEDIA_TYPES.reduce((n, t) => n + r.completed[t], 0) : 0);
	const fmt = (n: number) => new Intl.NumberFormat(intlLocale[i18n.locale]).format(Math.round(n));
	const bg: Record<MediaType, string> = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	};
	const text: Record<MediaType, string> = {
		movie: 'text-movie',
		tv: 'text-tv',
		anime: 'text-anime',
		manga: 'text-manga',
		book: 'text-book'
	};
	const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
	// The wall needs enough posters to fill the opening: the year's few are repeated
	const wallPosters = $derived(
		r?.wall.length
			? Array.from({ length: Math.max(40, r.wall.length) }, (_, i) => r.wall[i % r.wall.length])
			: []
	);
	// The perfect scores make their own poster once there are enough of them; otherwise the top 5
	// The posters fill the space left under the title: the column count that gives the largest poster
	let gridW = $state(0);
	let gridH = $state(0);
	const starGrid = $derived.by(() => {
		const n = r?.favorites.length ?? 0;
		const gap = gridW < 640 ? 6 : 12;
		let best = { cols: 1, w: 0 };
		for (let cols = 1; cols <= n; cols++) {
			const rows = Math.ceil(n / cols);
			const w = Math.min(
				(gridW - (cols - 1) * gap) / cols,
				((gridH - (rows - 1) * gap) / rows) * (2 / 3)
			);
			if (w > best.w) best = { cols, w };
		}
		return { ...best, w: Math.floor(Math.min(best.w, 220)), gap };
	});
	// The hours laid end to end from 1 January: which days they cover, in each type's colour
	const year = $derived(r?.year ?? data.year);
	const yearDays = $derived(
		Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(year, m + 1, 0)).getUTCDate())
	);
	const litDays = $derived(Math.min(365, (r?.hours ?? 0) / 24));
	const dayType = (d: number): MediaType | null => {
		if (d >= Math.ceil(litDays)) return null;
		let acc = 0;
		for (const x of hoursByType) {
			acc += x.h / totalHours;
			if ((d + 0.5) / Math.ceil(litDays) <= acc) return x.t;
		}
		return hoursByType.at(-1)?.t ?? null;
	};
	const litUntil = $derived(
		new Intl.DateTimeFormat(intlLocale[i18n.locale], {
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		}).format(new Date(Date.UTC(year, 0, 1) + Math.max(0, Math.ceil(litDays) - 1) * 86_400_000))
	);
	const stub = $derived(
		r
			? [
					{ label: m.recapPage.stubHours, value: fmt(r.hours) },
					{ label: m.profile.completed, value: fmt(completedTotal) },
					r.favoritesCount
						? { label: m.recapPage.stubStars, value: fmt(r.favoritesCount) }
						: { label: m.recapPage.stubDays, value: fmt(r.activeDays) },
					r.genre ? { label: m.recapPage.stubGenre, value: genreName(r.genre, i18n.locale) } : null
				].filter((x) => x !== null)
			: []
	);
	const doneTypes = $derived(r ? MEDIA_TYPES.filter((t) => r.completed[t] > 0) : []);
	const totalHours = $derived(
		Math.max(
			1,
			hoursByType.reduce((n, x) => n + x.h, 0)
		)
	);
	const maxMonth = $derived(Math.max(1, ...(r?.perMonth ?? [])));
	const unitsLine = $derived(
		r
			? [
					r.units.episode && m.recapPage.episodes(fmt(r.units.episode)),
					r.units.chapter && m.recapPage.chapters(fmt(r.units.chapter)),
					r.units.pages && m.recapPage.pages(fmt(r.units.pages))
				]
					.filter(Boolean)
					.join(', ')
			: ''
	);
	const storyFile = $derived(`recap-${data.year}-${data.owner.username}.png`);
	const ghost = 'btn border border-on-accent/30 text-on-accent hover:border-on-accent';

	// Slides: only those with something to show
	type Slide = 'open' | 'time' | 'done' | 'months' | 'stars' | 'top' | 'verdict';
	const slides = $derived<Slide[]>(
		r
			? (
					[
						'open',
						r.hours ? 'time' : null,
						completedTotal ? 'done' : null,
						r.busiestMonth ? 'months' : null,
						r.favoritesCount >= data.starsMin ? 'stars' : r.top.length ? 'top' : null,
						'verdict'
					] as (Slide | null)[]
				).filter((s): s is Slide => s !== null)
			: []
	);
	let current = $state(0);
	const active = $derived(slides[current]);
	const go = (i: number) => (current = Math.max(0, Math.min(slides.length - 1, i)));
	const reduced =
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	function onKey(e: KeyboardEvent) {
		if (e.altKey || e.ctrlKey || e.metaKey) return;
		if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
		const step = { ArrowRight: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, PageUp: -1 }[e.key];
		if (step) {
			e.preventDefault();
			go(current + step);
		} else if (e.key === 'Home') go(0);
		else if (e.key === 'End') go(slides.length - 1);
	}

	// A click on the slide moves on, on its left third goes back; links and buttons keep theirs
	function onDeckClick(e: MouseEvent & { currentTarget: HTMLElement }) {
		if ((e.target as HTMLElement).closest('a, button')) return;
		const box = e.currentTarget.getBoundingClientRect();
		go(current + (e.clientX - box.left < box.width / 3 ? -1 : 1));
	}

	// The wheel turns the slides, one per gesture, unless the slide itself has to scroll
	let wheelLock = 0;
	function onWheel(e: WheelEvent & { currentTarget: HTMLElement }) {
		const slide = e.currentTarget.querySelector<HTMLElement>('[data-slide]');
		if (slide && slide.scrollHeight > slide.clientHeight + 4) return;
		if (Math.abs(e.deltaY) < 20 || Date.now() < wheelLock) return;
		wheelLock = Date.now() + 700;
		go(current + Math.sign(e.deltaY));
	}
</script>

<svelte:window onkeydown={(e) => r && onKey(e)} />

<Meta
	title={r ? m.recapPage.of(data.year, name) : m.cards.recapYear(data.year)}
	description={r
		? `${m.recapPage.summary(fmt(r.hours), completedTotal)}${r.personality ? ` · ${m.recap.personalities[r.personality].title}` : ''}`
		: m.recapPage.coming(data.year, data.releaseLabel)}
	card={`${path}/card.png${cardQuery}`}
/>

{#if !r}
	<!-- Teaser: only the date and blurred shapes, no data -->
	<section
		class="relative isolate flex flex-col items-center gap-8 overflow-hidden py-10 text-center"
	>
		<div aria-hidden="true" class="absolute inset-0 -z-10 opacity-60 blur-3xl">
			<div class="absolute top-8 left-[8%] size-56 rounded-full bg-movie/40"></div>
			<div class="absolute top-24 right-[10%] size-64 rounded-full bg-anime/40"></div>
			<div class="absolute bottom-0 left-[35%] size-60 rounded-full bg-accent/40"></div>
		</div>
		<p class="eyebrow">{m.cards.soon}</p>
		<h1
			class="font-display text-[72px] leading-[0.9] font-extrabold tracking-tight sm:text-[128px]"
		>
			{m.cards.recap}<br /><span class="text-accent-ink">{data.year}</span>
		</h1>
		<p class="max-w-md text-lg text-muted">
			{m.recapPage.teaser(data.isSelf ? null : name)}
		</p>
		<div class="flex gap-3" role="timer" aria-label={m.recapPage.timer}>
			{#each countdown as c (c.label)}
				<div class="flex w-20 flex-col items-center card py-3 sm:w-24">
					<span class="font-display text-[36px] leading-none font-extrabold tabular-nums"
						>{String(c.value).padStart(2, '0')}</span
					>
					<span class="mt-1 text-xs text-muted">{c.label}</span>
				</div>
			{/each}
		</div>
		<p class="font-semibold">{m.recapPage.meet(data.releaseLabel)}</p>
		<!-- Blurred placeholders: the shape of what is coming, nothing real -->
		<div aria-hidden="true" class="grid w-full max-w-2xl grid-cols-3 gap-3 blur-md select-none">
			{#each [0, 1, 2] as i (i)}
				<div class="flex aspect-[2/3] items-center justify-center rounded-2xl bg-surface-2">
					<span class="font-display text-5xl font-extrabold text-muted">?</span>
				</div>
			{/each}
		</div>
		<div class="flex flex-wrap justify-center gap-2">
			<ShareButton title={m.cards.recapYear(data.year)} {path} class="btn-accent" />
			{#if !data.isSelf}
				<a href={resolve('recap')} class="btn-ghost">{m.recapPage.mine}</a>
			{/if}
		</div>
	</section>
{:else}
	<!-- One slide at a time, like a story: keys, wheel, click (left third goes back) or the dots.
		 The keys are handled on the window, so the click here is not the only way in. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<div
		class="relative isolate -mt-4 h-[calc(100dvh-8.5rem-var(--nav-h))] overflow-hidden rounded-[28px] border border-line bg-surface select-none sm:-mt-6 md:h-[calc(100dvh-9rem)]"
		role="region"
		aria-roledescription={m.recapPage.slideshow}
		aria-label={m.recapPage.of(r.year, name)}
		onclick={onDeckClick}
		onwheel={onWheel}
	>
		<div class="absolute inset-x-4 top-3 z-20 flex gap-1.5 sm:inset-x-6 sm:top-4">
			{#each slides as s, i (s)}
				<button
					type="button"
					class="h-1.5 flex-1 cursor-pointer rounded-full motion-safe:transition-colors {i <=
					current
						? 'bg-ink'
						: 'bg-ink/15'}"
					aria-label={m.recapPage.slide(i + 1, slides.length)}
					aria-current={i === current ? 'step' : undefined}
					onclick={() => go(i)}
				></button>
			{/each}
		</div>

		{#key current}
			<section
				data-slide
				aria-label={m.recapPage.position(current + 1, slides.length)}
				class="absolute inset-0 flex flex-col overflow-y-auto px-5 pt-12 pb-20 sm:px-14 sm:pt-16 {active ===
				'verdict'
					? 'bg-accent text-on-accent'
					: ''}"
				in:fade={{ duration: reduced ? 0 : 280 }}
			>
				{#if active === 'open'}
					{#if wallPosters.length}
						<div aria-hidden="true" class="absolute inset-0 -z-10 overflow-hidden">
							<div
								class="recap-wall grid w-[130%] -translate-x-[12%] -translate-y-[6%] -rotate-6 grid-cols-5 gap-2 sm:grid-cols-8 sm:gap-3"
							>
								{#each wallPosters as w, i (i)}
									<img
										src={w.posterUrl}
										alt=""
										referrerpolicy="no-referrer"
										use:blankOnError
										class="aspect-[2/3] w-full rounded-lg bg-surface-2 object-cover"
									/>
								{/each}
							</div>
						</div>
						<div
							aria-hidden="true"
							class="absolute inset-0 -z-10 bg-linear-to-t from-surface via-surface/80 via-45% to-surface/10"
						></div>
					{/if}
					<div class="mt-auto flex flex-col gap-4">
						<p class="text-lg text-muted sm:text-xl">{m.recapPage.yearOf(r.year)}</p>
						<h1
							class="font-display text-[clamp(56px,min(13vw,20vh),168px)] leading-[0.85] font-extrabold tracking-[-0.04em] break-words"
						>
							{name}
						</h1>
						<p class="max-w-xl text-lg sm:text-xl">
							{#if completedTotal}
								{m.recapPage.opening(fmt(completedTotal), completedTotal)}
							{:else}
								{m.recapPage.nothing}
							{/if}
						</p>
					</div>
				{:else if active === 'time'}
					<div class="my-auto grid items-center gap-8 lg:grid-cols-[1fr_1.1fr] lg:gap-14">
						<div>
							<p
								class="font-display text-[clamp(72px,min(14vw,22vh),168px)] leading-[0.82] font-extrabold tracking-[-0.04em] text-accent-ink tabular-nums"
							>
								{fmt(r.hours)}
							</p>
							<h2 class="mt-4 font-display text-2xl font-bold sm:text-3xl">
								{m.recapPage.screen}
							</h2>
							<p class="mt-3 max-w-md text-lg text-muted">
								{#if litDays >= 365}
									{m.recapPage.overYear}
								{:else if litDays >= 1}
									{m.recapPage.until(litUntil)}
								{:else}
									{m.recapPage.underDay}
								{/if}
							</p>
							<ul class="mt-6 flex flex-wrap gap-x-5 gap-y-2">
								{#each hoursByType as x (x.t)}
									<li class="flex items-center gap-2">
										<span class="size-3 rounded-sm {bg[x.t]}" aria-hidden="true"></span>
										<span>{m.typePlural[x.t]}</span>
										<span class="text-muted tabular-nums">{fmt(x.h)} h</span>
									</li>
								{/each}
							</ul>
						</div>
						<!-- The year, one row per month: the days the hours fill are lit -->
						<ol
							class="flex flex-col gap-[3px] sm:gap-1"
							aria-label={m.recapPage.covered(year, litUntil)}
						>
							{#each yearDays as n, mi (mi)}
								{@const start = yearDays.slice(0, mi).reduce((a, b) => a + b, 0)}
								<li class="flex items-center gap-2" aria-hidden="true">
									<span class="w-4 shrink-0 text-[11px] text-muted"
										>{month(mi + 1)
											.slice(0, 1)
											.toUpperCase()}</span
									>
									<span class="grid flex-1 grid-cols-31 gap-[3px] sm:gap-1">
										{#each { length: n }, d (d)}
											{@const t = dayType(start + d)}
											<span class="aspect-square rounded-[2px] {t ? bg[t] : 'bg-ink/8'}"></span>
										{/each}
									</span>
								</li>
							{/each}
						</ol>
					</div>
				{:else if active === 'done'}
					<div class="my-auto flex flex-col gap-6">
						<h2 class="text-lg text-muted">{m.recapPage.doneIn(r.year)}</h2>
						<!-- Like closing credits: one line per type -->
						<dl
							class="grid grid-cols-[auto_1fr] items-baseline gap-x-5 font-display text-[clamp(40px,min(9vw,13vh),112px)] leading-[0.95] font-extrabold tracking-[-0.04em] sm:gap-x-8"
						>
							{#each doneTypes as t (t)}
								<dd class="text-right tabular-nums {text[t]}">{fmt(r.completed[t])}</dd>
								<dt>
									{(r.completed[t] > 1 ? m.typePlural[t] : m.type[t]).toLowerCase()}
								</dt>
							{/each}
						</dl>
						{#if unitsLine}<p class="max-w-2xl text-lg text-muted">
								{m.recapPage.along(unitsLine)}
							</p>{/if}
					</div>
				{:else if active === 'months' && r.busiestMonth}
					{@const peak = r.perMonth[r.busiestMonth - 1]}
					<div class="my-auto flex flex-col gap-8">
						<h2
							class="max-w-3xl font-display text-[clamp(28px,min(4.5vw,7vh),48px)] leading-[1.05] font-extrabold"
						>
							{m.recapPage.busiest(capitalize(month(r.busiestMonth)), peak ? fmt(peak) : null)}
						</h2>
						<ol class="grid h-[38vh] grid-cols-12 gap-1.5 pt-6 sm:gap-3">
							{#each r.perMonth as h, i (i)}
								{@const busiest = i + 1 === r.busiestMonth}
								<li
									class="flex h-full flex-col justify-end gap-2"
									aria-label={m.recapPage.monthHours(capitalize(month(i + 1)), fmt(h))}
								>
									<span class="relative flex flex-1 flex-col justify-end rounded-lg bg-ink/[0.03]">
										{#if h}
											<span
												class="absolute inset-x-0 -translate-y-full pb-1 text-center text-[11px] tabular-nums sm:text-xs {busiest
													? 'font-bold text-ink'
													: 'text-muted'}"
												style:bottom="{(h / maxMonth) * 100}%"
												aria-hidden="true">{fmt(h)}</span
											>
										{/if}
										<span
											class="block rounded-lg {busiest ? 'bg-accent' : 'bg-ink/25'}"
											style:height="{(h / maxMonth) * 100}%"
										></span>
									</span>
									<span
										class="text-center text-xs {busiest ? 'font-bold text-ink' : 'text-muted'}"
										aria-hidden="true"
										>{month(i + 1)
											.slice(0, 1)
											.toUpperCase()}</span
									>
								</li>
							{/each}
						</ol>
					</div>
				{:else if active === 'stars'}
					<div class="flex flex-col gap-3">
						<p class="flex gap-1 text-accent-ink" aria-label={m.stars.half(5)}>
							{#each [1, 2, 3, 4, 5] as i (i)}
								<svg
									aria-hidden="true"
									class="size-6 sm:size-7"
									viewBox="0 0 24 24"
									fill="currentColor"
									><path
										d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"
									></path></svg
								>
							{/each}
						</p>
						<h2
							class="font-display text-[clamp(36px,min(6.5vw,9vh),88px)] leading-[0.92] font-extrabold tracking-[-0.04em]"
						>
							{m.recapPage.stars(data.isSelf)}
						</h2>
						<p class="text-lg text-muted">
							{m.recapPage.starsLine(
								fmt(r.favoritesCount),
								scale,
								data.isSelf ? null : name,
								fmt(completedTotal),
								r.favoritesCount > r.favorites.length ? r.favorites.length : null
							)}
						</p>
					</div>
					<!-- Every perfect score, as large as the slide allows -->
					<div class="mt-6 min-h-0 flex-1" bind:clientWidth={gridW} bind:clientHeight={gridH}>
						{#if starGrid.w > 0}
							<ul
								class="grid h-full content-center justify-start"
								style:grid-template-columns="repeat({starGrid.cols}, {starGrid.w}px)"
								style:gap="{starGrid.gap}px"
							>
								{#each r.favorites as f, i (f.mediaId)}
									<li>
										<a
											href={resolve('/(app)/media/[id]', { id: String(f.mediaId) })}
											title={f.title}
											aria-label={f.title}
											use:workmenu={{ work: workOf(f) }}
										>
											<Poster
												src={f.posterUrl}
												title={f.title}
												delay={reduced ? 0 : Math.min(i * 35, 1200)}
												class="w-full rounded-lg tile-frame"
											/>
										</a>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{:else if active === 'top'}
					<div class="my-auto flex flex-col gap-6 sm:gap-8">
						<h2
							class="font-display text-[clamp(28px,min(4.5vw,7vh),48px)] leading-[1.05] font-extrabold"
						>
							{m.recapPage.top(r.top.length)}
						</h2>
						<!-- A podium: the first stands taller, the rest line up beside it -->
						<ol class="grid grid-cols-4 gap-3 sm:flex sm:items-end sm:gap-5">
							{#each r.top as t, i (t.mediaId)}
								<li class={i === 0 ? 'col-span-4 sm:w-[min(28vh,20vw)]' : 'sm:w-[min(19vh,13vw)]'}>
									<a
										href={resolve('/(app)/media/[id]', { id: String(t.mediaId) })}
										use:workmenu={{ work: workOf(t) }}
										class="group flex text-ink no-underline {i === 0
											? 'items-end gap-4 sm:flex-col sm:items-start sm:gap-3'
											: 'flex-col gap-2'}"
									>
										<Poster
											src={t.posterUrl}
											title={t.title}
											class="rounded-xl tile-frame {i === 0 ? 'w-28 sm:w-full' : 'w-full'}"
										/>
										<span class="flex items-baseline gap-2">
											<span
												class="font-display leading-none font-extrabold text-accent-ink tabular-nums {i ===
												0
													? 'text-[52px]'
													: 'text-[26px]'}">{i + 1}</span
											>
											<span class="flex min-w-0 flex-col">
												<span
													class="line-clamp-2 leading-tight font-semibold group-hover:underline {i ===
													0
														? 'text-lg'
														: 'text-sm max-sm:sr-only'}">{t.title}</span
												>
												{#if t.score !== null && i === 0}<span class="text-sm text-muted"
														>★ {toScale(t.score, scale)}/{scale}</span
													>{/if}
											</span>
										</span>
									</a>
								</li>
							{/each}
						</ol>
					</div>
				{:else if active === 'verdict'}
					<div class="my-auto flex flex-col items-start gap-6">
						{#if r.personality}
							<p class="text-lg">{m.recapPage.verdict}</p>
							<p
								class="font-display text-[clamp(48px,min(10vw,16vh),128px)] leading-[0.88] font-extrabold tracking-[-0.04em]"
							>
								{m.recap.personalities[r.personality].title}
							</p>
							<p class="max-w-xl text-xl">
								{m.recap.personalities[r.personality].text}
							</p>
						{:else}
							<p class="font-display text-[clamp(36px,6vw,64px)] leading-none font-extrabold">
								{m.recapPage.next(r.year + 1)}
							</p>
						{/if}
						<!-- The ticket stub: the year in four lines, for a screenshot -->
						<dl
							class="mt-2 grid w-full max-w-3xl grid-cols-2 gap-x-6 gap-y-3 border-t-2 border-dashed border-on-accent/35 pt-5 sm:grid-cols-4"
						>
							{#each stub as x (x.label)}
								<div>
									<dt class="text-sm text-on-accent/70">{x.label}</dt>
									<dd class="font-display text-2xl font-extrabold tabular-nums">{x.value}</dd>
								</div>
							{/each}
						</dl>
						<div class="mt-2 flex flex-wrap gap-2">
							<ShareButton
								title={m.recapPage.of(r.year, name)}
								{path}
								class="btn bg-on-accent text-accent"
							/>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
							<a href={storyHref} download={storyFile} class={ghost}>{m.recapPage.story}</a>
							{#if !data.isSelf}
								<a href={resolve('recap')} class={ghost}>{m.recapPage.seeMine}</a>
							{/if}
						</div>
					</div>
				{/if}
			</section>
		{/key}

		<div class="absolute right-4 bottom-4 z-20 flex items-center gap-2 sm:right-6 sm:bottom-6">
			<span
				class="mr-1 text-sm tabular-nums {active === 'verdict'
					? 'text-on-accent/70'
					: 'text-muted'}">{current + 1} / {slides.length}</span
			>
			<button
				type="button"
				class="btn-ghost size-11 rounded-full px-0"
				aria-label={m.recapPage.prev}
				disabled={current === 0}
				onclick={() => go(current - 1)}
				><svg
					aria-hidden="true"
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"><path d="m15 18-6-6 6-6"></path></svg
				></button
			>
			<button
				type="button"
				class="btn-accent size-11 rounded-full px-0"
				aria-label={m.recapPage.next2}
				disabled={current === slides.length - 1}
				onclick={() => go(current + 1)}
				><svg
					aria-hidden="true"
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.5"
					stroke-linecap="round"
					stroke-linejoin="round"><path d="m9 18 6-6-6-6"></path></svg
				></button
			>
		</div>
	</div>
{/if}

<style>
	/* The one moving thing: the opening wall drifts slowly upward */
	@media (prefers-reduced-motion: no-preference) {
		.recap-wall {
			animation: recap-drift 60s linear infinite alternate;
		}
	}
	@keyframes recap-drift {
		to {
			translate: 0 -18%;
		}
	}
</style>
