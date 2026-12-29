<script lang="ts">
	import { flushSync, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import type { TransitionConfig } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { deserialize, enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { openSearch } from '#lib/search-ui.svelte.ts';
	import ActivityFeed from '#lib/components/ActivityFeed.svelte';
	import ImportBanner from '#lib/components/ImportBanner.svelte';
	import ListCard from '#lib/components/ListCard.svelte';
	import BookResume from '#lib/components/BookResume.svelte';
	import EntryMenu from '#lib/components/EntryMenu.svelte';
	import NewEpisodes from '#lib/components/NewEpisodes.svelte';
	import ProgressSheet from '#lib/components/ProgressSheet.svelte';
	import Marquee from '#lib/components/Marquee.svelte';
	import MediaShelf from '#lib/components/MediaShelf.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import Progress from '#lib/components/Progress.svelte';
	import ShelfSkeleton from '#lib/components/ShelfSkeleton.svelte';
	import Recalled from '#lib/components/Recalled.svelte';
	import StreamedShelf from '#lib/components/StreamedShelf.svelte';
	import StartHere from '#lib/components/StartHere.svelte';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import Tonight from '#lib/components/Tonight.svelte';
	import type { TonightPick } from '#lib/server/tonight.ts';
	import { MEDIA_TYPES, toScale, unitType, type EntryStatus } from '#lib/labels.ts';
	import { haptic } from '#lib/haptics.ts';
	import { longpress, scrolltap, type PressPoint } from '#lib/longpress.ts';
	import { edgefade } from '#lib/edgefade.ts';
	import { dismissedHere, showLists, workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';
	import { seasonPosition } from '#lib/seasons.ts';
	import type { DiscoverItem } from '#lib/server/discover.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { askSeenWhen } from '#lib/seen-when.svelte.ts';
	import { askRating, forgetRating } from '#lib/rating.svelte.ts';
	import { remember, undoable, undoLast } from '#lib/undo.svelte.ts';
	import type { PlaceUndo } from '#lib/book-progress.ts';
	import {
		enqueue,
		isOffline,
		isQueued,
		queuedIncrements,
		queuedProgress,
		queuedStatus
	} from '#lib/offline.svelte.ts';
	import type { EntryChange } from '#lib/server/library.ts';
	import type { EpisodeToRate } from '#lib/server/episodes.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();
	// The count swells and settles when it changes (not on first render: intros are off)
	const pop: (node: Element) => TransitionConfig = () =>
		matchMedia('(prefers-reduced-motion: reduce)').matches
			? { duration: 0 }
			: {
					duration: 320,
					css: (t: number) => `transform: scale(${1 + 0.45 * Math.sin(Math.PI * t)})`
				};
	// A work that joins or leaves "Reprendre": the other cards glide to their new place
	const glide = (node: Element, move: { from: DOMRect; to: DOMRect }) =>
		flip(node, move, {
			duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450
		});
	// A card whose status changed leaves the row: it shrinks away while the others glide over
	const leave: (node: Element) => TransitionConfig = () =>
		matchMedia('(prefers-reduced-motion: reduce)').matches
			? { duration: 0 }
			: {
					duration: 280,
					easing: cubicOut,
					css: (t: number) => `opacity: ${t}; transform: scale(${0.85 + 0.15 * t})`
				};
	let pending = $state<number | null>(null);
	// +1 shown before the server answers, until the page data is reloaded
	let bumped = $state<Record<number, number>>({});
	const scale = $derived(data.ratingScale);

	// Long press (right click, "⋯") on a "Reprendre" card: change its status from here
	type Resume = (typeof data.entries)[number];
	let menu = $state<{
		entry: Resume;
		via: PressPoint['via'];
		anchor: DOMRect;
		returnTo: HTMLElement | null;
	} | null>(null);
	// Hidden at once, until the reload confirms they left "En cours" (or brings them back)
	let removed = $state<Record<number, true>>({});
	// The cards keep the places they had when the page opened: a +1 makes a work the most recent,
	// and moving it under the finger would send the next +1 to its neighbour. Works started
	// meanwhile come first; the next visit sorts them again.
	let places = untrack(() => data.entries.map((e) => e.id));
	const inPlace = $derived.by(() => {
		const started = data.entries.filter((e) => !places.includes(e.id)).map((e) => e.id);
		places = [...started, ...places];
		return data.entries.toSorted((a, b) => places.indexOf(a.id) - places.indexOf(b.id));
	});
	const resume = $derived(
		inPlace.filter((e) => {
			if (removed[e.id]) return false;
			// A status changed offline (#133): gone until the sync says otherwise
			const queued = queuedStatus(e.id);
			return !queued || queued === 'in_progress';
		})
	);
	/** The progress shown: a save on its way, plus the +1s waiting for the connection (#133). */
	const shown = (e: Resume) => {
		// An open sheet or menu holds the entry as it was before the page data reloaded
		const { progress } = resume.find((r) => r.id === e.id) ?? e;
		const p = queuedProgress(e.id)?.progress ?? (bumped[e.id] ?? progress) + queuedIncrements(e.id);
		return e.totalUnits ? Math.min(p, e.totalUnits) : p;
	};

	function openMenu(entry: Resume, via: PressPoint['via']) {
		const card = document.querySelector<HTMLElement>(`[data-entry="${entry.id}"]`);
		if (!card) return;
		const focused = document.activeElement;
		menu = {
			entry,
			via,
			anchor: unscaled(card),
			returnTo:
				focused instanceof HTMLElement && card.contains(focused) ? focused : card.querySelector('a')
		};
		if (via === 'touch') haptic('tap');
	}
	/** The card's box at its normal size (it is still sunk by the long press when the menu opens). */
	function unscaled(card: HTMLElement) {
		const box = card.getBoundingClientRect();
		const k = 1 / (Number(getComputedStyle(card).scale) || 1);
		const [cx, cy, w, h] = [
			box.left + box.width / 2,
			box.top + box.height / 2,
			box.width,
			box.height
		];
		return new DOMRect(cx - (w * k) / 2, cy - (h * k) / 2, w * k, h * k);
	}
	function closeMenu() {
		const was = menu;
		menu = null;
		// Keyboard and mouse: back to the card (a finger does not need the focus ring)
		if (was && was.via !== 'touch' && !removed[was.entry.id])
			was.returnTo?.focus({ preventScroll: true });
	}
	// "Terminé" fills the progress: asked first when that counts many units as seen
	const completeJump = (e: Resume) => {
		const total = e.totalUnits;
		// The progress shown: a save may still be on its way, before the page data reloads
		const progress = shown(e);
		if (e.type === 'movie' || !total || progress >= total) return null;
		// Several episodes: the sheet asking when they were seen confirms it
		if ((e.type === 'tv' || e.type === 'anime') && total - progress > 1) return null;
		return m.home.completeJump(e.type, progress + 1, total);
	};
	async function post(action: string, fields: Record<string, string | number>) {
		const result = deserialize(await (await postAction(action, fields)).text());
		if (result.type !== 'success') throw new Error(`${action} failed`);
		return result.data;
	}
	/** Asks for a rating when a change finished the work (#123). */
	/** Or, after a +1, for the episode just seen when it has no score yet. */
	const rateIfDone = (
		e: Resume,
		change: { completed?: unknown; score?: unknown; episode?: unknown } | undefined
	) => {
		const target = { mediaId: e.mediaId, title: e.title, type: e.type, posterUrl: e.posterUrl };
		if (change?.completed) askRating(target, change.score as number | null);
		else if (change?.episode)
			askRating({ ...target, episode: change.episode as EpisodeToRate }, null);
	};
	// "Page reached" sheet (#138): a long press on +1, or a tap on the figure
	let sheet = $state<Resume | null>(null);
	// Mounted within the tap, so its field can take the focus there (iOS keyboard)
	const openSheet = (e: Resume) => flushSync(() => (sheet = e));
	async function saveProgress(e: Resume, progress: number) {
		const when = await askSeenWhen(e.type, progress - shown(e));
		if (!when) return;
		bumped[e.id] = progress;
		pending = e.id;
		try {
			const change = (await post('?/progress', {
				entryId: e.id,
				progress,
				...when
			})) as EntryChange;
			done();
			rateIfDone(e, change);
			await invalidateAll();
		} catch {
			toastError(m.home.progressFailed);
		}
		pending = null;
		// A later save may have replaced it meanwhile
		if (bumped[e.id] === progress) delete bumped[e.id];
	}
	// "Tonight" (#134): +1 on a show in progress, start a planned work, a movie in progress seen
	let tonightPending = $state<number | null>(null);
	async function tonightAct(p: TonightPick, status?: EntryStatus) {
		tonightPending = p.entryId;
		const target = { mediaId: p.mediaId, title: p.title, type: p.type, posterUrl: p.posterUrl };
		try {
			const change = (await post(status ? '?/status' : '?/increment', {
				entryId: p.entryId,
				...(status && { status })
			})) as {
				completed?: boolean;
				score?: number | null;
				episode?: EpisodeToRate | null;
				undo?: PlaceUndo;
			};
			remember({ id: p.entryId, mediaId: p.mediaId }, change?.undo);
			if (status === 'completed') askRating(target, null);
			else if (change?.completed) askRating(target, change.score ?? null);
			else if (change?.episode) askRating({ ...target, episode: change.episode }, null);
			done();
			await invalidateAll();
		} catch {
			toastError(m.tonight.failed);
		}
		tonightPending = null;
	}
	async function setStatus(e: Resume, status: EntryStatus) {
		if (isOffline()) {
			enqueue({ entryId: e.id, kind: 'status', status });
			done();
			return;
		}
		const when =
			status === 'completed'
				? await askSeenWhen(e.type, e.totalUnits ? e.totalUnits - shown(e) : null)
				: {};
		if (!when) return;
		removed[e.id] = true;
		try {
			await post('?/status', { entryId: e.id, status, ...when });
			if (status === 'completed')
				askRating(
					{ mediaId: e.mediaId, title: e.title, type: e.type, posterUrl: e.posterUrl },
					e.score
				);
			done();
			await invalidateAll();
		} catch {
			toastError(m.home.statusFailed);
		}
		delete removed[e.id];
	}
	// "Not interested any more" (#140): leaves Reprendre, its releases leave the week
	async function mute(e: Resume) {
		removed[e.id] = true;
		try {
			await post('?/mute', { entryId: e.id });
			done();
			await invalidateAll();
		} catch {
			toastError(m.home.statusFailed);
		}
		delete removed[e.id];
	}
	// +1 reloads the page data: keep the first provider lists, or every shelf would load again
	const { trending, discoveries, comingSoon, because, saga } = untrack(() => data);
	const memory = untrack(() => `home:${data.user?.username ?? ''}:${i18n.locale}`);
	let trendType = $state<(typeof MEDIA_TYPES)[number]>('movie');
	// "Not for me" (#176) leaves the shelves at once: they keep their first lists
	const kept = <T extends { provider: string; externalId: string }>(items: T[]) =>
		items.filter((r) => !dismissedHere.has(`${r.provider}:${r.externalId}`));
	// Members with a library see their suggestions first, trending lower (#176)
	const hasLibrary = $derived(!!data.user && (data.entries.length > 0 || data.planned.length > 0));
	const shelf = (items: DiscoverItem[]) =>
		kept(items).map((r) => ({
			...r,
			key: `${r.provider}:${r.externalId}`,
			note: r.because
				? m.home.becauseYou(r.because, r.becauseType === 'manga' || r.becauseType === 'book')
				: (r.year?.toString() ?? '')
		}));
</script>

<svelte:head><title>{m.nav.home} · Vulu</title></svelte:head>

<div class="flex flex-col gap-3 sm:gap-10">
	{#if !data.user}
		<!-- Signed out: say what Vulu is, and show it, before the shelves -->
		<section
			class="grid items-center gap-8 pb-4 sm:gap-10 sm:pb-2 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-14"
		>
			<div class="flex flex-col gap-5">
				<ul class="flex flex-wrap gap-2" aria-label={m.home.types}>
					{#each MEDIA_TYPES as t (t)}
						<li><TypeTag type={t} label={m.typePlural[t]} /></li>
					{/each}
				</ul>
				<h1 class="h1 text-balance">
					{m.home.hero} <span class="text-accent-ink">{m.home.heroAccent}</span>
				</h1>
				<p class="text-lg text-muted">
					{m.home.intro}
				</p>
				<div class="flex flex-wrap items-center gap-3">
					<a href={resolve('signup')} class="btn-accent px-6">{m.signup.submit}</a>
					<a href="#trending" class="btn-ghost">{m.home.explore}</a>
				</div>
				<p class="text-[13px] text-muted">
					{m.home.importFrom}
				</p>
			</div>
			<!-- Each pitch with a glimpse of the screen it describes (drawn, not live: aria-hidden) -->
			<ul class="flex flex-col gap-3">
				{#each m.home.pitches as p, i (p.title)}
					<li
						class="flex flex-col gap-3 card p-4 shadow-[0_20px_50px_-20px_rgb(0_0_0/0.35)] sm:flex-row sm:items-center sm:gap-5 lg:max-xl:flex-col lg:max-xl:items-start lg:max-xl:gap-3 {i ===
						1
							? 'lg:ml-10'
							: ''}"
					>
						<div aria-hidden="true" class="w-full shrink-0 sm:w-56">
							{#if i === 0}
								<div class="flex items-center gap-3">
									<span class="h-16 w-11 shrink-0 rounded-md bg-anime/35"></span>
									<span class="flex min-w-0 flex-1 flex-col gap-1.5">
										<span class="flex items-center justify-between gap-2">
											<span class="truncate text-sm font-semibold">Frieren</span>
											<span
												class="rounded-full bg-accent px-1.5 text-[11px] font-bold text-on-accent"
												>{m.home.newEpisodes(2)}</span
											>
										</span>
										<span class="h-1.5 rounded-full bg-surface-2"
											><span class="block h-full w-1/2 rounded-full bg-anime"></span></span
										>
										<span class="flex items-center justify-between text-xs text-muted"
											>14 / 28<span
												class="rounded-lg bg-accent px-2.5 py-0.5 font-display text-sm font-extrabold text-on-accent"
												>+1</span
											></span
										>
									</span>
								</div>
							{:else if i === 1}
								<span class="flex flex-col gap-1.5 text-sm">
									<span class="flex items-baseline gap-3"
										><span class="font-display font-extrabold text-tv tabular-nums">21:00</span
										><span class="truncate">Severance <span class="text-muted">S3E2</span></span
										></span
									>
									<span class="flex items-baseline gap-3"
										><span class="font-display font-extrabold text-anime tabular-nums">23:30</span
										><span class="truncate">Dandadan <span class="text-muted">S3E1</span></span
										></span
									>
								</span>
							{:else}
								<span class="flex items-center gap-1.5">
									<span class="h-14 w-10 rounded-md bg-movie/35"></span>
									<span class="h-14 w-10 rounded-md bg-book/35"></span>
									<span class="h-14 w-10 rounded-md bg-manga/35"></span>
									<span class="h-14 w-10 rounded-md bg-tv/35"></span>
									<span class="ml-1 text-xl text-accent-ink">★</span>
								</span>
							{/if}
						</div>
						<div class="flex flex-col gap-1">
							<h2 class="font-display text-base font-bold">{p.title}</h2>
							<p class="text-sm text-muted">{p.text}</p>
						</div>
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		<h1 class="sr-only">{m.nav.home}</h1>
	{/if}

	{#if data.importJob}<ImportBanner job={data.importJob} />{/if}

	{#if data.recap}
		<a
			href={resolve('recap')}
			class="group relative isolate flex flex-wrap items-center justify-between gap-x-6 gap-y-2 overflow-hidden card rounded-[22px] px-6 py-5 text-ink no-underline"
		>
			<span
				aria-hidden="true"
				class="absolute -top-10 -right-6 -z-10 size-40 rounded-full bg-accent/30 blur-2xl"
			></span>
			<span class="flex flex-col">
				<span class="eyebrow">{data.recap.open ? m.home.recapOut : m.home.recapSoon}</span>
				<span class="font-display text-2xl font-extrabold"
					>{m.home.recapTitle(data.recap.year)}</span
				>
			</span>
			<span class="font-semibold text-accent-ink group-hover:underline">
				{#if data.recap.open}
					{m.home.recapDiscover} →
				{:else if data.recap.days <= 1}
					{m.home.tomorrow} →
				{:else}
					{m.home.recapIn(data.recap.days, data.recap.release)} →
				{/if}
			</span>
		</a>
	{/if}

	{#if data.user}
		<section aria-labelledby="resume" class="flex flex-col gap-2.5 sm:gap-4">
			<h2 id="resume" class="h2">{m.home.resume}</h2>
			{#if resume.length}
				<!-- One scrollable row, like the shelves below; the padding keeps card shadows visible -->
				<ul
					class="-mx-2 -mt-2 flex snap-x scroll-px-2 [scrollbar-width:thin] gap-4 overflow-x-auto px-2 pt-2 pb-2"
					use:scrolltap
					use:edgefade
				>
					{#each resume as e (e.id)}
						{@const unit = m.unit[unitType(e.type, e.bookUnit)]}
						{@const progress = shown(e)}
						{@const position = seasonPosition(e.seasons, progress)}
						{@const href = resolve('/(app)/media/[id]', { id: String(e.mediaId) })}
						{@const byPage = e.type === 'book' && e.bookUnit !== 'chapters'}
						<!-- The whole card opens the work (a link covers it), except the +1 button. The link is
						     not the title: the scrolling title's transform would shrink its click area.
						     A long press (right click, "⋯") opens the status menu instead; no native callout. -->
						<li
							animate:glide
							transition:leave
							data-entry={e.id}
							use:longpress={{ onpress: (at) => openMenu(e, at.via) }}
							class="group relative flex w-[min(340px,85vw)] shrink-0 snap-start gap-4 card p-3.5 tile-frame select-none [-webkit-touch-callout:none]"
						>
							<a {href} draggable="false" class="absolute inset-0 rounded-2xl"
								><span class="sr-only">{e.title}</span></a
							>
							<!-- Mouse and keyboard: shown on hover or focus. Touch: the long press (kept for screen readers) -->
							<button
								type="button"
								aria-haspopup="dialog"
								aria-label={m.home.changeStatus(e.title)}
								class="absolute top-2 right-2 z-10 grid size-8 cursor-pointer place-items-center rounded-full bg-surface text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-surface-2 hover:text-ink pointer-coarse:sr-only"
								onclick={(ev) => openMenu(e, ev.detail === 0 ? 'keyboard' : 'mouse')}
								><svg
									aria-hidden="true"
									width="18"
									height="18"
									viewBox="0 0 24 24"
									fill="currentColor"
									><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle
										cx="19"
										cy="12"
										r="2"
									/></svg
								></button
							>
							{#if byPage}
								<BookResume
									entry={e}
									{scale}
									oncompleted={(score) => rateIfDone(e, { completed: true, score })}
									onundone={() => forgetRating(e.mediaId)}
								/>
							{:else}
								<!-- self-start: cards share the row's height, the poster keeps its 2:3 -->
								<Poster
									src={e.posterUrl}
									title={e.title}
									type={e.type}
									class="w-21 self-start rounded-[10px]"
								/>
								<div class="flex min-w-0 flex-1 flex-col gap-1">
									<div class="flex items-center gap-1.5">
										<TypeTag type={e.type} /><NewEpisodes
											count={e.aired - progress}
											next={e.nextSeason}
										/>
									</div>
									<!-- One line, scrolling when too long: every card fits the poster's height -->
									<div aria-hidden="true">
										<Marquee
											class="text-[17px] leading-tight font-semibold text-ink group-hover:underline"
										>
											{e.title}
										</Marquee>
									</div>
									<!-- A +1 just made (undone from here), else the next episode, else the year -->
									<p class="flex min-h-5 min-w-0 items-center text-[13px]" aria-live="polite">
										{#if undoable(e.id)}
											<span class="truncate font-semibold text-success tabular-nums"
												>{m.home.justDone(e.type, undoable(e.id))}</span
											>
											<button
												type="button"
												class="relative z-10 -my-3 min-h-11 shrink-0 cursor-pointer px-2 font-semibold text-success underline"
												aria-label={m.home.undoLabel(e.title)}
												onclick={() => undoLast()}>{m.common.undo}</button
											>
										{:else if isQueued(e.id)}
											<span class="truncate text-accent-ink" data-pending-sync
												>{m.offline.pending}</span
											>
										{:else if e.next && progress === e.progress}
											<span class="truncate text-muted" data-next
												>{m.home.next}
												<span class="text-ink">{e.next.label}</span>{e.next.date
													? ` · ${e.next.date}`
													: e.next.title && data.spoilers !== 'titles'
														? ` · ${e.next.title}`
														: ''}</span
											>
										{:else}
											<span class="truncate text-muted"
												>{[e.year, e.score !== null && `★ ${toScale(e.score, scale)}/${scale}`]
													.filter(Boolean)
													.join(' · ')}</span
											>
										{/if}
									</p>
									{#if unit}
										<div class="mt-auto flex items-center gap-3">
											<div class="flex flex-1 flex-col gap-1.5">
												{#if position}
													<!-- Series: the season being watched, not the whole show -->
													<Progress
														value={position.seen}
														max={position.count}
														label={m.home.progressSeason(e.title, position.season)}
													/>
													<p class="text-[13px] text-muted tabular-nums">
														<span class="font-semibold text-ink">S{position.season}</span> · {m.home
															.ep}
														{#key progress}<strong
																in:pop
																class="inline-block font-semibold text-ink">{position.seen}</strong
															>{/key} / {position.count}
													</p>
												{:else}
													{#if e.totalUnits}
														<Progress
															value={progress}
															max={e.totalUnits}
															label={m.home.progress(e.title)}
														/>
													{/if}
													<!-- Above the card's link: a tap types the page reached (#138) -->
													<button
														type="button"
														class="relative z-10 -mx-1 cursor-pointer self-start rounded-md px-1 text-left text-[13px] text-muted tabular-nums hover:bg-surface-2"
														aria-label={m.progressSheet.openLabel(e.title)}
														onclick={() => openSheet(e)}
													>
														{#key progress}<strong
																in:pop
																class="inline-block font-semibold text-ink">{progress}</strong
															>{/key}{e.totalUnits ? ` / ${e.totalUnits}` : ''}
														{unit}
													</button>
												{/if}
											</div>
											<!-- A long press (right click) on +1 opens "Page reached" when there are no seasons -->
											<form
												class="relative z-10"
												method="post"
												action="?/increment"
												use:longpress={{
													onpress: () => {
														if (position) return;
														openSheet(e);
														haptic('tap');
													},
													ignore: ''
												}}
												use:enhance={({ cancel }) => {
													// No connection: kept on the device, sent when it is back (#133)
													if (isOffline()) {
														cancel();
														enqueue({ entryId: e.id, kind: 'increment' });
														done();
														return;
													}
													// Shown at once; the reload brings the saved value (or the old one back)
													pending = e.id;
													bumped[e.id] = progress + 1;
													return async ({ update, result }) => {
														if (result.type === 'success') {
															rateIfDone(e, result.data);
															remember(e, result.data?.undo as PlaceUndo | undefined);
															await update();
															haptic('success');
														} else toastError(m.home.progressFailed);
														pending = null;
														delete bumped[e.id];
													};
												}}
											>
												<input type="hidden" name="entryId" value={e.id} />
												<button
													disabled={pending === e.id}
													aria-busy={pending === e.id}
													aria-label={m.home.plusOne(
														m.unitOne[unitType(e.type, e.bookUnit)] ?? '',
														e.title
													)}
													class="btn-accent min-w-14">+1</button
												>
											</form>
										</div>
									{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{:else if data.libraryCount}
				<!-- Phones (#177): a library already, nothing in progress: one line, not the welcome card -->
				<p class="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted">
					{m.home.nothing}
					{#if data.plannedCount}
						<a href="{resolve('library')}?status=planned" class="btn-ghost">{m.home.seePlanned}</a>
					{:else}
						<button type="button" class="btn-ghost" onclick={openSearch}
							>{m.startHere.search}</button
						>
					{/if}
				</p>
			{:else}
				<StartHere title={m.home.nothing} />
			{/if}
		</section>
		{#if data.tonight}
			<Tonight
				picks={data.tonight}
				pending={tonightPending}
				onplus={(p) => tonightAct(p)}
				onstatus={(p, status) => tonightAct(p, status)}
			/>
		{/if}
		{#if data.week.length}{@render weekShelf()}{/if}
		{#if sheet}
			{@const e = sheet}
			<ProgressSheet
				title={e.title}
				type={unitType(e.type, e.bookUnit)}
				progress={shown(e)}
				total={e.totalUnits}
				confirmComplete={completeJump(e)}
				onsave={(n) => saveProgress(e, n)}
				oncomplete={() => setStatus(e, 'completed')}
				onclose={() => (sheet = null)}
			/>
		{/if}
		{#if menu}
			{@const e = menu.entry}
			<EntryMenu
				title={e.title}
				status={e.status}
				type={e.type}
				anchor={menu.anchor}
				keyboard={menu.via === 'keyboard'}
				href={resolve('/(app)/media/[id]', { id: String(e.mediaId) })}
				confirmComplete={completeJump(e)}
				onselect={(s) => setStatus(e, s)}
				onmute={e.type === 'tv' || e.type === 'anime' ? () => mute(e) : undefined}
				onlists={(when) => showLists(workOf(e), when)}
				onclose={closeMenu}
			/>
		{/if}
	{/if}

	{#if !hasLibrary}{@render trendingShelf()}{/if}

	{#if data.user}
		<StreamedShelf
			id="discover"
			{memory}
			title={m.home.discover}
			loading={m.home.discoverLoading}
			parts={discoveries}
			items={shelf}
		/>
	{/if}

	<Recalled id="{memory}:because" promise={because}>
		{#snippet children(b)}
			{#if b && kept(b.items).length}
				<section aria-labelledby="because" class="flex flex-col gap-2.5 sm:gap-4">
					<h2 id="because" class="h2">
						{m.home.becauseYou(b.title, b.type === 'manga' || b.type === 'book')}
					</h2>
					<MediaShelf
						items={kept(b.items).map((r) => ({
							...r,
							key: `${r.provider}:${r.externalId}`,
							note: r.year?.toString() ?? ''
						}))}
						label={m.home.becauseYou(b.title, b.type === 'manga' || b.type === 'book')}
					/>
				</section>
			{/if}
		{/snippet}
	</Recalled>

	{#if data.user}
		<StreamedShelf
			id="saga"
			{memory}
			title={m.home.continueSaga}
			loading={m.home.sagaLoading}
			parts={saga}
			items={(list) =>
				kept(list).map((r) => ({
					...r,
					key: `${r.provider}:${r.externalId}`,
					note: m.home.sequelOf(r.after)
				}))}
		/>
	{/if}

	{#if data.planned.length}
		<section aria-labelledby="planned" class="flex flex-col gap-2.5 sm:gap-4">
			<h2 id="planned" class="h2">{m.home.planned}</h2>
			<MediaShelf
				items={data.planned.map((p) => ({
					...p,
					key: String(p.mediaId),
					note: m.home.plannedSince(p.since)
				}))}
				label={m.home.planned}
			/>
		</section>
	{/if}

	<StreamedShelf
		id="coming-soon"
		{memory}
		title={m.home.comingSoon}
		loading={m.home.comingSoonLoading}
		parts={comingSoon}
		items={(list) =>
			list.map((r) => ({
				...r,
				key: `${r.provider}:${r.externalId}`,
				badge: r.release,
				note: r.sequelOf ? m.home.sequelOf(r.sequelOf) : r.by ? m.home.by(r.by) : undefined
			}))}
	/>

	{#if hasLibrary}{@render trendingShelf()}{/if}

	{#if data.popular.length}
		<section aria-labelledby="popular" class="flex flex-col gap-2.5 sm:gap-4">
			<h2 id="popular" class="h2">{m.home.popular}</h2>
			<MediaShelf
				items={data.popular.map((p) => ({
					...p,
					key: String(p.mediaId),
					// A count of one or two says the site is empty more than it says popular
					note: p.members >= 3 ? m.home.members(p.members) : undefined
				}))}
				label={m.home.popular}
			/>
		</section>
	{/if}

	{#if data.lists.length}
		<section aria-labelledby="popular-lists" class="flex flex-col gap-2.5 sm:gap-4">
			<h2 id="popular-lists" class="h2">{m.lists.popular}</h2>
			<ul class="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-5 gap-y-6">
				{#each data.lists as list (list.id)}
					<li><ListCard {list} /></li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.user}
		<section aria-labelledby="friends" class="flex flex-col gap-3">
			<div class="flex items-baseline justify-between gap-4">
				<h2 id="friends" class="h2">{m.home.following}</h2>
				<a href={resolve('activity')} class="text-sm font-semibold">{m.home.allActivity} →</a>
			</div>
			{#if data.friends.length}
				<ActivityFeed items={data.friends} {scale} />
			{:else}
				<p class="text-muted">
					{m.home.noActivity}
				</p>
			{/if}
		</section>
	{/if}
</div>

{#snippet trendingShelf()}
	<section aria-labelledby="trending" class="flex flex-col gap-2.5 sm:gap-4">
		<div
			class="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-4"
		>
			<h2 id="trending" class="h2">{m.home.trending}</h2>
			<!-- Radios like the media page statuses: a row of <button>s does not scroll on iOS Safari -->
			<div class="scroll-row" role="radiogroup" aria-label={m.home.trendingType} use:edgefade>
				{#each MEDIA_TYPES as t (t)}
					<label
						class="relative chip cursor-pointer has-checked:border-ink has-checked:bg-ink has-checked:text-bg has-focus-visible:outline-2 has-focus-visible:outline-accent"
						><input
							type="radio"
							name="trendType"
							value={t}
							bind:group={trendType}
							class="sr-only"
						/>{m.typePlural[t]}</label
					>
				{/each}
			</div>
		</div>
		{#key trendType}
			<Recalled id="{memory}:trending:{trendType}" promise={trending[trendType]}>
				{#snippet pending()}<ShelfSkeleton label={m.home.trendingLoading} />{/snippet}
				{#snippet children(list)}
					{#if list?.length}
						<MediaShelf
							items={shelf(list)}
							label={m.home.trendingLabel(m.typePlural[trendType])}
							ranked
						/>
					{:else}
						<p class="text-muted">{m.home.trendingDown}</p>
					{/if}
				{/snippet}
			</Recalled>
		{/key}
	</section>
{/snippet}

{#snippet weekShelf()}
	<section aria-labelledby="week" class="flex flex-col gap-2.5 sm:gap-4">
		<div class="flex items-baseline justify-between gap-4">
			<h2 id="week" class="h2">{m.home.week}</h2>
			<a href={resolve('calendar')} class="text-sm font-semibold">{m.home.allCalendar} →</a>
		</div>
		<ul
			class="gap-4 max-sm:-mx-2 max-sm:flex max-sm:snap-x max-sm:scroll-px-2 max-sm:overflow-x-auto max-sm:px-2 max-sm:pb-2 sm:grid sm:[grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]"
			use:scrolltap
			use:edgefade
		>
			{#each data.week as w (w.key)}
				<!-- Whole card opens the work, like the resume cards -->
				<li
					class="group relative flex gap-4 card p-3.5 tile-frame max-sm:w-[min(300px,80vw)] max-sm:shrink-0 max-sm:snap-start"
					use:workmenu={{
						work: {
							mediaId: w.mediaId,
							type: w.type,
							title: w.mediaTitle,
							posterUrl: w.posterUrl
						}
					}}
				>
					<Poster src={w.posterUrl} title={w.mediaTitle} class="w-16 rounded-[10px]" />
					<div class="flex min-w-0 flex-1 flex-col gap-1">
						<div class="flex items-baseline justify-between gap-2">
							<p class="text-[13px] font-semibold text-accent-ink first-letter:uppercase">
								{w.weekday}
								{w.dayNumber}{w.time ? ` · ${w.time}` : ''}
							</p>
							<span
								class="shrink-0 rounded-md bg-surface-2 px-2 py-0.5 text-xs font-semibold text-muted"
								>{w.countdown}</span
							>
						</div>
						<a
							href={resolve('/(app)/media/[id]', { id: String(w.mediaId) })}
							class="line-clamp-2 leading-tight font-semibold text-ink no-underline group-hover:underline after:absolute after:inset-0 after:rounded-2xl"
							>{w.mediaTitle}</a
						>
						<div class="mt-auto flex flex-col gap-1.5 pt-1">
							{#if w.season}
								<!-- Series: the season coming out, not the whole show -->
								<Progress
									value={w.season.seen}
									max={w.season.count}
									release={w.season.release}
									label={m.home.progressSeason(w.mediaTitle, w.season.number)}
								/>
							{:else if w.totalUnits}
								<Progress
									value={w.progress}
									max={w.totalUnits}
									release={w.release}
									label={m.home.progress(w.mediaTitle)}
								/>
							{/if}
							<p class="flex justify-between gap-2 text-[13px] text-muted">
								<span class="truncate"
									>{w.episode}{w.count > 1 ? ` · ${m.home.episodes(w.count)}` : ''}</span
								>
								{#if w.season}<span class="shrink-0 tabular-nums"
										>S{w.season.number} ·
										<strong class="font-semibold text-ink">{w.season.seen}</strong> / {w.season
											.count}
										{m.home.seen}</span
									>
								{:else if w.totalUnits}<span class="shrink-0 tabular-nums"
										><strong class="font-semibold text-ink">{w.progress}</strong> / {w.totalUnits}
										{m.home.seen}</span
									>{/if}
							</p>
						</div>
					</div>
				</li>
			{/each}
		</ul>
	</section>
{/snippet}
