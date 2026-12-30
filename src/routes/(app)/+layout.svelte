<script lang="ts">
	import { onMount } from 'svelte';
	import { afterNavigate, beforeNavigate, goto, invalidateAll, onNavigate } from '$app/navigation';
	import {
		installBackSwipe,
		keepPicture,
		slidOff,
		swipedBack,
		swipeSettled
	} from '#lib/back-swipe.ts';
	import { pageTransition, showSkeleton as revealSkeleton } from '#lib/view-transitions.ts';
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';
	import { followNavigation, sliding } from '#lib/browse.svelte.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import CompletionDate from '#lib/components/CompletionDate.svelte';
	import RateSheet from '#lib/components/RateSheet.svelte';
	import SeenWhen from '#lib/components/SeenWhen.svelte';
	import { askPendingRating } from '#lib/rating.svelte.ts';
	import { flush, loadQueue } from '#lib/offline.svelte.ts';
	import { toastError } from '#lib/toast.svelte.ts';
	import Celebration from '#lib/components/Celebration.svelte';
	import { celebrate, streakMilestone, trackTap } from '#lib/celebrate.svelte.ts';
	import { untrack } from 'svelte';
	import LocalePicker from '#lib/components/LocalePicker.svelte';
	import MediaSkeleton from '#lib/components/MediaSkeleton.svelte';
	import QuickAdd from '#lib/components/QuickAdd.svelte';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import WorkMenu from '#lib/components/WorkMenu.svelte';
	import ScanSheet from '#lib/components/ScanSheet.svelte';
	import SearchBox from '#lib/components/SearchBox.svelte';
	import Toaster from '#lib/components/Toaster.svelte';
	import { navigationStarted, opening } from '#lib/opening.svelte.ts';
	import { openSearch, scanUi, searchUi } from '#lib/search-ui.svelte.ts';
	import type { LayoutProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, children }: LayoutProps = $props();

	// The row of works a media page was opened from lives while browsing its works (#97)
	afterNavigate(followNavigation);
	// A work still importing is not opened once the member has gone elsewhere (#148)
	beforeNavigate(navigationStarted);
	// Cross-fades, and posters flying into the media page (#122); not while swiping (#97)
	onNavigate((nav) => {
		// The page is here: too late for its placeholder
		clearTimeout(skeletonTimer);
		// The iPhone's back swipe has its own animation: the page just takes its place under it
		return swipedBack()
			? slidOff()
			: pageTransition(nav, {
					skip: sliding.active,
					hrefOf: (id) => resolve('/(app)/media/[id]', { id })
				});
	});
	$effect(() => installBackSwipe());
	beforeNavigate(({ type }) => type !== 'popstate' && keepPicture());
	afterNavigate(swipeSettled);
	// A work finished on the page just left is asked about here (#123)
	afterNavigate(({ to }) => to && askPendingRating(to.url.pathname));

	// Changes made offline (#133): sent at the app's start and whenever the connection is back
	async function sync() {
		if (!data.user) return;
		const refused = await flush(() => invalidateAll());
		if (refused) toastError(m.offline.refused(refused));
	}
	// Streak and yearly goal milestones (#127): celebrated when the page data says one was just
	// crossed, never on the first reading
	let seen: { streak: number; goals: string[] } | null = null;
	$effect(() => {
		const now = data.milestones;
		untrack(() => {
			if (now && seen) {
				const streak = streakMilestone(seen.streak, now.streak);
				if (streak) celebrate(m.celebrate.streak(streak));
				for (const type of now.goals)
					if (!seen.goals.includes(type)) celebrate(m.celebrate.goal(m.typePlural[type]), type);
			}
			seen = now;
		});
	});

	onMount(() => {
		loadQueue();
		void sync();
	});

	// Placeholder while a work loads, only past a short delay so fast loads do not flash
	// (not while swiping to the next work: the placeholder beside the page stands in)
	const loadingMedia = $derived(
		!sliding.active && (opening.active || navigating.to?.route.id === '/(app)/media/[id]')
	);
	let showSkeleton = $state(false);
	let skeletonTimer: ReturnType<typeof setTimeout> | undefined;
	let headerHeight = $state(0);
	$effect(() => {
		if (!loadingMedia) return void (showSkeleton = false);
		const id = navigating.to?.params?.id;
		// The page may arrive between the delay and the browser calling `show` back: shown then, the
		// placeholder would stay for good
		let over = false;
		skeletonTimer = setTimeout(() => {
			// The card's poster flies into the placeholder (#122)
			revealSkeleton(
				() => {
					if (over) return;
					showSkeleton = true;
					scrollTo(0, 0);
				},
				navigating.to?.route.id === '/(app)/media/[id]' ? id : undefined,
				(work) => resolve('/(app)/media/[id]', { id: work })
			);
		}, 150);
		return () => {
			over = true;
			clearTimeout(skeletonTimer);
		};
	});

	// Main sections: in the header on wide screens, in the bottom tab bar on phones.
	// `icon` is the inner SVG markup of a 24x24 stroked icon.
	const links = $derived([
		{
			href: resolve(''),
			label: m.nav.home,
			icon: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'
		},
		{
			href: resolve('library'),
			label: m.nav.library,
			icon: '<rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="18" rx="1"/><path d="m17 4.2 2.9-.8 3 16.4-2.9.8z"/>'
		},
		{
			href: resolve('lists'),
			label: m.nav.lists,
			icon: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'
		},
		{
			href: resolve('calendar'),
			label: m.nav.calendar,
			icon: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'
		}
	]);
	// Less frequent pages: in the account menu
	const more = $derived([
		{ href: resolve('activity'), label: m.nav.activity },
		{ href: resolve('stats'), label: m.nav.stats },
		{ href: resolve('history'), label: m.nav.history },
		{ href: resolve('import'), label: m.nav.import },
		{ href: resolve('integrations'), label: m.nav.integrations },
		{ href: resolve('settings'), label: m.nav.settings }
	]);
	const isCurrent = (href: string) =>
		href === resolve('') ? page.url.pathname === href : page.url.pathname.startsWith(href);

	let menu: HTMLDetailsElement | undefined = $state();
	let quickAdd: QuickAdd | undefined = $state();
	const plusIcon =
		'<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
	// The account menu closes after navigating, on a click elsewhere, and on Escape
	$effect(() => {
		void page.url.pathname;
		if (menu) menu.open = false;
		searchUi.open = false;
	});

	// Phones: the tab bar slides away while scrolling down and comes back on the way up
	let navHidden = $state(false);
	let lastY = 0;
	function onScroll() {
		const y = scrollY;
		if (Math.abs(y - lastY) < 10) return;
		navHidden = y > lastY && y > 80;
		lastY = y;
	}
	$effect(() => {
		void page.url.pathname;
		navHidden = false;
	});
	// The quick start has its own bar of choices in the tab bar's place
	const noTabs = $derived(page.route.id === '/(app)/start');
	$effect(() => {
		document.documentElement.classList.toggle('nav-hidden', navHidden || noTabs);
	});

	async function signOut() {
		await authClient.signOut();
		await invalidateAll();
		await goto(resolve(''));
	}
</script>

<svelte:window
	ononline={sync}
	onpointerdowncapture={trackTap}
	onscroll={onScroll}
	onclick={(e) => {
		if (menu?.open && !e.composedPath().includes(menu)) menu.open = false;
	}}
	onkeydown={(e) => {
		if (e.key === 'Escape' && menu?.open) {
			menu.open = false;
			menu.querySelector('summary')?.focus();
		}
	}}
/>

<!-- On media pages the backdrop runs up under the header (no line between them): its height
	 lets the page pull the picture up -->
<header
	bind:offsetHeight={headerHeight}
	class="relative z-40 border-b {page.route.id === '/(app)/media/[id]' || showSkeleton
		? 'border-transparent'
		: 'border-line'}"
>
	<!-- Phones: one line (logo, magnifier, avatar); the magnifier swaps it for the search field -->
	<div
		class="mx-auto flex max-w-(--page-w) items-center gap-x-3 px-4 py-3 sm:px-6 md:gap-x-7 md:py-3.5"
	>
		<a
			href={resolve('')}
			class="font-display text-[26px] font-extrabold tracking-tight text-ink no-underline {searchUi.open
				? 'max-md:hidden'
				: ''}">vulu<span class="text-accent">.</span></a
		>
		<nav aria-label={m.nav.main} class="hidden gap-1 text-sm md:flex">
			{#each links as link (link.href)}
				{@const current = isCurrent(link.href)}
				<a
					href={link.href}
					class="rounded-[10px] px-3.5 py-2.5 no-underline {current
						? 'bg-surface-2 font-semibold text-ink'
						: 'text-muted hover:text-ink'}"
					aria-current={current ? 'page' : undefined}
					><!-- The hidden bold copy keeps the width fixed when the link becomes current --><span
						class="inline-grid"
						><span class="invisible col-start-1 row-start-1 font-semibold">{link.label}</span><span
							class="col-start-1 row-start-1">{link.label}</span
						></span
					></a
				>
			{/each}
		</nav>
		<SearchBox class="flex-[1_1_240px] {searchUi.open ? '' : 'max-md:hidden'}" />
		{#if searchUi.open}
			<button
				type="button"
				class="cursor-pointer text-sm font-semibold text-muted hover:text-ink md:hidden"
				onclick={() => (searchUi.open = false)}>{m.common.cancel}</button
			>
		{/if}
		<div class="ml-auto flex items-center gap-2 {searchUi.open ? 'max-md:hidden' : ''}">
			{#if data.user}
				<button
					type="button"
					aria-label={m.quickAdd.title}
					title={m.quickAdd.title}
					class="hidden size-10 cursor-pointer items-center justify-center rounded-full bg-accent text-on-accent hover:brightness-110 md:flex"
					onclick={() => quickAdd?.open()}
				>
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- static icon markup -->
					{@html plusIcon}
				</button>
			{/if}
			<button
				type="button"
				aria-label={m.nav.openSearch}
				class="flex size-10 cursor-pointer items-center justify-center rounded-full text-ink hover:bg-surface-2 md:hidden"
				onclick={openSearch}
				><svg
					aria-hidden="true"
					width="22"
					height="22"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg
				></button
			>
			{#if data.user}
				<a
					href={resolve('notifications')}
					aria-label={data.socialCount ? m.bell.count(data.socialCount) : m.bell.title}
					title={m.bell.title}
					aria-current={isCurrent(resolve('notifications')) ? 'page' : undefined}
					class="relative flex size-10 items-center justify-center rounded-full text-ink hover:bg-surface-2"
					><svg
						aria-hidden="true"
						width="22"
						height="22"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						><path
							d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"
						/></svg
					>{#if data.socialCount}<span
							aria-hidden="true"
							class="absolute top-0.5 right-0 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold text-on-accent tabular-nums"
							>{data.socialCount > 9 ? '9+' : data.socialCount}</span
						>{/if}</a
				>
				<details bind:this={menu} class="relative">
					<summary
						aria-label={m.nav.account}
						class="flex cursor-pointer list-none items-center rounded-full border border-line p-0.5 hover:border-muted [&::-webkit-details-marker]:hidden"
					>
						<Avatar
							src={data.user.avatarUrl}
							name={data.user.displayName || data.user.username}
							class="size-9"
						/>
					</summary>
					<div class="absolute right-0 z-40 mt-2 flex w-60 flex-col card p-1.5 text-sm shadow-xl">
						<a
							href={resolve('/(app)/u/[username]', { username: data.user.username })}
							class="flex flex-col rounded-lg px-3 py-2.5 text-ink no-underline hover:bg-surface-2"
						>
							<span class="font-semibold">{data.user.displayName || data.user.username}</span>
							<span class="text-[13px] text-muted">{m.nav.profile}</span>
						</a>
						<div class="my-1 border-t border-line"></div>
						{#each more as link (link.href)}
							{@const current = isCurrent(link.href)}
							<a
								href={link.href}
								aria-current={current ? 'page' : undefined}
								class="flex min-h-10 items-center rounded-lg px-3 text-ink no-underline hover:bg-surface-2 {current
									? 'bg-surface-2 font-semibold'
									: ''}">{link.label}</a
							>
						{/each}
						<div class="my-1 border-t border-line"></div>
						<button
							type="button"
							class="flex min-h-10 cursor-pointer items-center rounded-lg px-3 text-left text-muted hover:bg-surface-2 hover:text-ink"
							onclick={signOut}>{m.nav.signOut}</button
						>
					</div>
				</details>
			{:else}
				<!-- A visitor's language at hand; signed in, it is in the settings -->
				<div class="text-[13px]"><LocalePicker /></div>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus a query string -->
				<a
					href="{resolve('login')}?redirectTo={encodeURIComponent(
						page.url.pathname + page.url.search
					)}"
					class="btn-accent px-4 text-sm no-underline">{m.nav.signIn}</a
				>
			{/if}
		</div>
	</div>
</header>

<main
	class="mx-auto max-w-(--page-w) px-4 py-10 sm:px-6 sm:py-12"
	style:--header-h={headerHeight ? `${headerHeight}px` : undefined}
>
	{#if showSkeleton}
		<MediaSkeleton />
	{:else}
		{@render children()}
	{/if}
</main>

<footer
	class="mx-auto max-w-(--page-w) border-t border-line px-4 pt-8 pb-36 text-xs text-muted sm:px-6 md:pb-12"
>
	<!-- The TMDB attribution sits on the privacy page, under Sources -->
	<div class="flex flex-wrap items-center justify-between gap-3">
		<p>
			{m.nav.data}
			<a href="{resolve('privacy')}#sources">{m.nav.sources}</a>
		</p>
		<!-- Signed out, it is in the header -->
		{#if data.user}<LocalePicker />{/if}
	</div>
</footer>

{#if data.user}
	<QuickAdd bind:this={quickAdd} />
{/if}
<CommandPalette signedIn={!!data.user} />
<Celebration />
{#if scanUi.open}<ScanSheet />{/if}
<WorkMenu signedIn={!!data.user} />

{#snippet navLink(link: (typeof links)[number])}
	{@const current = isCurrent(link.href)}
	<a
		href={link.href}
		aria-current={current ? 'page' : undefined}
		class="flex min-h-15 flex-col items-center justify-center gap-1 text-[11px] font-semibold no-underline {current
			? 'text-ink'
			: 'text-muted'}"
	>
		<svg
			aria-hidden="true"
			width="22"
			height="22"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			class={current ? 'text-accent-ink' : ''}
		>
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- static icon markup defined above -->
			{@html link.icon}
		</svg>
		{link.label}
	</a>
{/snippet}

{#if !noTabs}<nav
		aria-label={m.nav.main}
		class="fixed inset-x-0 bottom-0 z-40 grid {data.user
			? 'grid-cols-5'
			: 'grid-cols-4'} border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur transition-transform md:hidden {navHidden
			? 'translate-y-[calc(100%+1.5rem)]'
			: ''}"
	>
		{#each links.slice(0, 2) as link (link.href)}{@render navLink(link)}{/each}
		{#if data.user}
			<!-- Raised out of the bar, except on media pages where their action bar sits right above -->
			<div
				class="flex justify-center {page.route.id === '/(app)/media/[id]'
					? 'items-center'
					: 'items-start'}"
			>
				<button
					type="button"
					aria-label={m.quickAdd.title}
					class="flex cursor-pointer items-center justify-center rounded-full bg-accent text-on-accent ring-4 ring-bg {page
						.route.id === '/(app)/media/[id]'
						? 'size-11'
						: '-mt-5 size-14 shadow-[0_8px_20px_-6px_rgb(0_0_0/0.5)]'}"
					onclick={() => quickAdd?.open()}
				>
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- static icon markup -->
					{@html plusIcon}
				</button>
			</div>
		{/if}
		{#each links.slice(2) as link (link.href)}{@render navLink(link)}{/each}
	</nav>{/if}

<Toaster />
{#if data.user}<CompletionDate /><RateSheet /><SeenWhen />{/if}
