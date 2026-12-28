<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import CreditsRow from '#lib/components/Credits.svelte';
	import EpisodeStill from '#lib/components/EpisodeStill.svelte';
	import Spoiler from '#lib/components/Spoiler.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import Progress from '#lib/components/Progress.svelte';
	import RatingHistogram from '#lib/components/RatingHistogram.svelte';
	import StarRating from '#lib/components/StarRating.svelte';
	import { toScale } from '#lib/labels.ts';
	import { scrolltap } from '#lib/longpress.ts';
	import { edgefade } from '#lib/edgefade.ts';
	import { postAction, toastError } from '#lib/toast.svelte.ts';
	import { deserialize } from '$app/forms';
	import { askRating, forgetRating } from '#lib/rating.svelte.ts';
	import type { EpisodeToRate } from '#lib/server/episodes.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { askSeenWhen } from '#lib/seen-when.svelte.ts';
	import { bottombar } from '#lib/bottombar.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();

	const work = $derived(data.media);
	const ep = $derived(data.episode);
	const scale = $derived(data.ratingScale);
	// Spoiler protection (#125): an unseen episode of a work in the library, until revealed
	const spoil = $derived(data.spoilers !== 'off' && data.inLibrary);
	let revealed = $state<number | null>(null);
	const hide = $derived(spoil && !ep.seen && revealed !== ep.id);
	const reveal = () => (revealed = ep.id);
	const epTitle = (e: { number: number; title: string | null; seen: boolean }) =>
		(spoil && data.spoilers === 'titles' && !e.seen ? null : e.title) ?? m.media.episode(e.number);
	const episodeHref = (id: number) =>
		resolve('/(app)/media/[id]/episodes/[episodeId]', {
			id: String(work.id),
			episodeId: String(id)
		});
	// Back to the work, on this episode's season
	const backHref = $derived(
		`${resolve('/(app)/media/[id]', { id: String(work.id) })}${ep.seasonId ? `?saison=${ep.seasonId}` : ''}#episodes-title`
	);
	const seasonName = $derived(
		ep.seasonNumber === null
			? m.media.episodes
			: ep.seasonNumber === 0
				? m.media.specials
				: m.media.season(ep.seasonNumber)
	);
	const position = $derived(ep.season && ep.season.episodes.findIndex((e) => e.id === ep.id) + 1);
	// Stars count in halves: 1 to 10 half-stars
	const rated = $derived(ep.myScore == null ? 0 : Math.round(ep.myScore / 10));

	let busy = $state(false);
	async function send(action: 'episode' | 'rate', fields: Record<string, string | number>) {
		busy = true;
		const res = await postAction(`?/${action}`, fields).catch(() => null);
		const result = res?.ok ? deserialize(await res.text()) : null;
		await invalidateAll();
		busy = false;
		if (result?.type !== 'success') return toastError(m.quickAdd.failed);
		const episode = result.data?.episode as EpisodeToRate | null | undefined;
		// Seen here, where the stars are: asked on the next page if still not rated (#123)
		if (action === 'episode' && episode)
			askRating(
				{
					mediaId: work.id,
					title: work.title,
					type: work.type,
					posterUrl: work.posterUrl,
					episode
				},
				null,
				{ later: true }
			);
		if (action === 'rate') forgetRating(work.id, ep.id);
	}
	// The season strip opens on this episode, without scrolling the page itself, then slides
	// to each episode reached from it (previous / next, the strip itself)
	let strip = $state<HTMLOListElement>();
	let stripShown = false;
	$effect(() => {
		void ep.id;
		const li = strip?.querySelector<HTMLElement>('[aria-current="page"]')?.parentElement;
		if (!strip || !li) return;
		const slide = stripShown && !matchMedia('(prefers-reduced-motion: reduce)').matches;
		strip.scrollTo({
			left: li.offsetLeft - (strip.clientWidth - li.clientWidth) / 2,
			behavior: slide ? 'smooth' : 'instant'
		});
		stripShown = true;
	});
	async function toggleSeen() {
		// Earlier episodes not seen yet are marked with this one (specials stand alone)
		const catchUp = !ep.seen && ep.seasonNumber !== 0 && ep.previous && !ep.previous.seen;
		const when = catchUp ? await askSeenWhen(work.type, null) : {};
		if (when) await send('episode', { seen: String(!ep.seen), ...when });
	}
	// Clicking the current rating again clears it
	const rate = (h: number) => send('rate', { score: h === rated ? '' : toScale(h * 10, scale) });
	const neighbourMeta = (n: NonNullable<typeof ep.next>) =>
		n.seen
			? n.seenOn
				? m.media.seenOn(n.seenOn)
				: m.media.seen
			: n.airDate
				? m.media.aired(n.airDate)
				: '';
</script>

<svelte:head><title>{ep.label} · {work.title} · Vulu</title></svelte:head>

{#snippet check(size: number)}
	<svg
		aria-hidden="true"
		width={size}
		height={size}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="3"
		stroke-linecap="round"
		stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
	>
{/snippet}
{#snippet chevron(d: string)}
	<svg
		aria-hidden="true"
		class="shrink-0 text-muted"
		width="20"
		height="20"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"><path {d}></path></svg
	>
{/snippet}

<div class="flex flex-col gap-8 pb-24 md:pb-0">
	<!-- Back to the work: always the first thing on the page -->
	<nav aria-label={m.media.breadcrumb} class="flex flex-wrap items-center gap-x-6 gap-y-3">
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
		<a href={backHref} class="flex min-w-0 items-center gap-3 text-ink no-underline">
			{@render chevron('m15 6-6 6 6 6')}
			<Poster
				src={work.posterUrl}
				title={work.title}
				type={work.type}
				class="w-9 shrink-0 rounded-md"
			/>
			<span class="flex min-w-0 flex-col leading-tight">
				<span class="truncate font-semibold">{work.title}</span>
				<span class="text-[13px] text-muted"
					>{seasonName}{ep.season?.title && ep.season.title !== seasonName
						? ` · ${ep.season.title}`
						: ''}</span
				>
			</span>
			<span class="ml-auto shrink-0 text-[13px] font-semibold text-accent-ink sm:hidden"
				>{m.media.seeShow}</span
			>
		</a>
		{#if ep.season && position}
			<div class="flex min-w-56 flex-1 items-center justify-end gap-3 max-sm:hidden">
				<span class="text-[13px] whitespace-nowrap text-muted tabular-nums"
					>{m.media.position(position, ep.season.episodes.length)}</span
				>
				{#if data.user}
					<div class="w-40">
						<Progress
							value={ep.season.seen}
							max={ep.season.episodes.length}
							label={m.media.seasonSeen}
						/>
					</div>
				{/if}
			</div>
		{/if}
	</nav>

	<div class="flex flex-wrap items-start gap-x-10 gap-y-6">
		<div class="min-w-0 flex-[3_1_520px] max-sm:-mx-4">
			<Spoiler hidden={hide} onreveal={reveal} class="sm:rounded-2xl"
				><EpisodeStill src={ep.stillUrl} class="sm:rounded-2xl" /></Spoiler
			>
		</div>

		<div class="flex min-w-0 flex-[2_1_340px] flex-col gap-5">
			<header class="flex flex-col gap-2">
				<p class="text-[13px] font-bold tracking-wider text-muted tabular-nums">{ep.label}</p>
				<h1
					class="font-display text-[32px] leading-none font-extrabold tracking-tight text-balance sm:text-[44px]"
				>
					{hide && data.spoilers === 'titles'
						? m.media.episode(ep.number)
						: (ep.title ?? m.media.episode(ep.number))}
				</h1>
				<p class="text-muted">
					{[
						ep.airDate && (ep.aired ? m.media.aired(ep.airDate) : m.media.airs(ep.airDate)),
						ep.runtimeMinutes ? `${ep.runtimeMinutes} min` : null
					]
						.filter(Boolean)
						.join(' · ')}
				</p>
			</header>

			{#if ep.overview}
				<Spoiler hidden={hide} onreveal={reveal} class="rounded-xl"
					><p class="leading-relaxed">{ep.overview}</p></Spoiler
				>
			{/if}

			{#if ep.credits && (ep.credits.crew.length || ep.credits.cast.length)}
				<!-- That episode's people (#160), always TMDB's; guest stars can spoil a return -->
				<CreditsRow credits={ep.credits} type="tv" hideGuests={hide} />
			{/if}

			{#if data.user}
				<section aria-label={m.media.tracking} class="flex flex-col gap-4 card rounded-[20px] p-4">
					<div class="flex flex-wrap items-center gap-x-4 gap-y-2 max-md:hidden">
						<button
							type="button"
							aria-pressed={ep.seen}
							disabled={busy || !ep.aired}
							onclick={toggleSeen}
							class={ep.seen ? 'btn border-2 border-success text-success' : 'btn-accent'}
							>{@render check(18)}{ep.seen ? m.media.seen : m.media.markSeen}</button
						>
						<span class="text-[13px] {ep.seenOn.length ? 'text-success' : 'text-muted'}"
							>{#if ep.seenOn.length}{m.media.seenOn(ep.seenOn.join(', '))}{:else if !ep.aired}{m
									.media.notAired}{:else if ep.seasonNumber !== 0}{m.media.marksBefore}{/if}</span
						>
					</div>
					<p class="text-[13px] md:hidden {ep.seenOn.length ? 'text-success' : 'text-muted'}">
						{ep.seenOn.length ? m.media.seenOn(ep.seenOn.join(', ')) : m.media.notSeen}
					</p>
					<div class="h-px bg-line max-md:hidden"></div>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<span class="text-sm font-semibold">{m.media.episodeRating}</span>
						<StarRating {rated} onrate={rate} />
					</div>
					<p class="text-xs text-muted">
						{m.media.episodeRatingHelp}
					</p>
				</section>
			{:else}
				<p class="text-sm text-muted">
					<a href="{resolve('login')}?redirectTo={encodeURIComponent(episodeHref(ep.id))}"
						>{m.media.signIn}</a
					>{m.media.toMarkEpisode}
				</p>
			{/if}

			<section aria-labelledby="community-title" class="flex flex-col gap-2">
				<h2 id="community-title" class="text-[13px] font-semibold text-muted">
					{m.media.community}
				</h2>
				{#if ep.community.count}
					<RatingHistogram {...ep.community} {scale} />
				{:else}
					<p class="text-sm text-muted">{m.media.noRating}</p>
				{/if}
			</section>
		</div>
	</div>

	{#if ep.previous || ep.next}
		<nav aria-label={m.media.neighbours} class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			{#each [ep.previous, ep.next] as n, i (i)}
				{#if n}
					<a
						href={episodeHref(n.id)}
						class="flex min-w-0 items-center gap-3 card p-3 text-ink no-underline hover:border-muted {i
							? 'sm:col-start-2 sm:flex-row-reverse sm:text-right'
							: ''}"
					>
						{@render chevron(i ? 'm9 6 6 6-6 6' : 'm15 6-6 6 6 6')}
						<span class="w-24 shrink-0 sm:w-28"
							><Spoiler hidden={spoil && !n.seen} class="rounded-lg"
								><EpisodeStill src={n.stillUrl} /></Spoiler
							></span
						>
						<span class="flex min-w-0 flex-col">
							<span class="text-xs text-muted"
								>{i ? m.library.next : m.library.prev} · {n.label}</span
							>
							<span class="truncate font-semibold"
								>{spoil && data.spoilers === 'titles' && !n.seen
									? n.label
									: (n.title ?? n.label)}</span
							>
							<span class="text-xs {n.seen ? 'text-success' : 'text-muted'}"
								>{neighbourMeta(n)}</span
							>
						</span>
					</a>
				{/if}
			{/each}
		</nav>
	{/if}

	{#if ep.season && ep.season.episodes.length > 1}
		<section aria-labelledby="season-strip" class="flex flex-col gap-3">
			<div class="flex items-baseline justify-between gap-3">
				<h2 id="season-strip" class="h2 text-xl">
					{ep.seasonNumber === null ? m.media.episodes : m.media.inSeason}
				</h2>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
				<a href={backHref} class="text-sm font-semibold">{m.media.allEpisodes}</a>
			</div>
			<ol
				bind:this={strip}
				class="relative flex gap-3 overflow-x-auto pb-1"
				use:scrolltap
				use:edgefade
			>
				{#each ep.season.episodes as e (e.id)}
					{@const current = e.id === ep.id}
					<li class="w-40 shrink-0">
						<a
							href={episodeHref(e.id)}
							aria-current={current ? 'page' : undefined}
							class="flex flex-col gap-1 rounded-2xl border p-2 text-ink no-underline {current
								? 'border-accent bg-accent/10'
								: 'border-line bg-surface hover:border-muted'}"
						>
							<Spoiler hidden={current ? hide : spoil && !e.seen} class="rounded-lg"
								><EpisodeStill src={e.stillUrl} /></Spoiler
							>
							<span
								class="text-xs {current
									? 'text-accent-ink'
									: e.seen
										? 'text-success'
										: 'text-muted'}"
								>E{e.number}{current
									? ` · ${m.media.thisEpisode}`
									: e.seen
										? ` · ${m.media.seenShort}`
										: ''}</span
							>
							<span class="truncate text-sm font-semibold"
								>{current
									? hide && data.spoilers === 'titles'
										? m.media.episode(e.number)
										: (e.title ?? m.media.episode(e.number))
									: epTitle(e)}</span
							>
						</a>
					</li>
				{/each}
			</ol>
		</section>
	{/if}
</div>

{#if data.user}
	<!-- Phones: seen and next stay under the thumb, clear of the tab bar's raised add button -->
	<div
		use:bottombar
		class="fixed inset-x-0 bottom-(--nav-h) z-30 flex items-center gap-2 border-t border-line bg-surface/95 px-4 pt-2.5 pb-[calc(0.625rem+var(--add-rise,0px)+var(--nav-pad))] backdrop-blur transition-[bottom] md:hidden"
	>
		<button
			type="button"
			aria-pressed={ep.seen}
			disabled={busy || !ep.aired}
			onclick={toggleSeen}
			class="flex-1 {ep.seen ? 'btn border-2 border-success text-success' : 'btn-accent'}"
			>{@render check(18)}{ep.seen ? m.media.seenUndo : m.media.markSeen}</button
		>
		{#if ep.next}
			<a href={episodeHref(ep.next.id)} aria-label={m.media.nextEpisode} class="btn-ghost w-12 px-0"
				>{@render chevron('m9 6 6 6-6 6')}</a
			>
		{/if}
	</div>
{/if}
