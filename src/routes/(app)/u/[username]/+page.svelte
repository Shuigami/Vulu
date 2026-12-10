<script lang="ts">
	import Meta from '#lib/components/Meta.svelte';
	import { flip } from 'svelte/animate';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import ActivityFeed from '#lib/components/ActivityFeed.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import ChallengeGoals from '#lib/components/ChallengeGoals.svelte';
	import ListCard from '#lib/components/ListCard.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import SignUpPrompt from '#lib/components/SignUpPrompt.svelte';
	import StoryButton from '#lib/components/StoryButton.svelte';
	import { toScale } from '#lib/labels.ts';
	import { sortable } from '#lib/sortable.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();
	const p = $derived(data.profile);
	const name = $derived(p.user.displayName || p.user.username);
	const scale = $derived(data.ratingScale);
	const completedCount = $derived(p.completed.reduce((n, c) => n + c.count, 0));
	const list = (which: 'followers' | 'following') =>
		resolve('/(app)/u/[username]/[which]', { username: p.user.username, which });

	// One's own favorites move with a long press then a drag, or the arrows
	let favorites = $derived(p.favorites);
	let orderForm: HTMLFormElement | undefined = $state();
	const ids = (list: { mediaId: number }[]) => list.map((f) => f.mediaId).join(',');
	function moved(from: number, to: number) {
		const next = [...favorites];
		next.splice(to, 0, ...next.splice(from, 1));
		return next;
	}
</script>

<Meta
	title={name}
	description={data.shared
		? m.challenge.summary(
				data.shared.year,
				data.shared.goals.reduce((n, g) => n + g.done, 0),
				data.shared.goals.reduce((n, g) => n + g.goal, 0)
			)
		: `@${p.user.username} · ${m.profile.followers(p.followers)} · ${m.profile.completedWorks(completedCount)}`}
	card={data.shared
		? `/u/${p.user.username}/challenge/card.png?defi=${data.shared.year}`
		: `/u/${p.user.username}/card.png`}
	type="profile"
/>

<div class="flex flex-col gap-12">
	<section class="flex flex-wrap items-center gap-x-6 gap-y-4">
		<Avatar src={p.user.avatarUrl} {name} class="size-20 text-3xl" />
		<div class="min-w-48 flex-1">
			<h1 class="font-display text-[36px] leading-none font-extrabold tracking-tight">{name}</h1>
			<p class="mt-1.5 text-sm text-muted">
				@{p.user.username}{p.user.profileVisibility === 'private' ? ` · ${m.profile.private}` : ''}
			</p>
			<p class="mt-2 flex gap-4 text-sm">
				<a href={list('followers')} class="text-muted no-underline hover:text-ink"
					><strong class="text-ink">{p.followers}</strong>
					{m.cards.followers(p.followers)}</a
				>
				<a href={list('following')} class="text-muted no-underline hover:text-ink"
					><strong class="text-ink">{p.following}</strong>
					{m.profile.following(p.following)}</a
				>
			</p>
		</div>
		<a href={resolve('/(app)/u/[username]/recap', { username: p.user.username })} class="btn-ghost"
			>{m.cards.recapYear(data.recapYear)}</a
		>
		{#if !p.isSelf}
			<a
				href={resolve('/(app)/u/[username]/compat', { username: p.user.username })}
				class="btn-ghost">{m.profile.compare}</a
			>
		{/if}
		<ShareButton title={name} />
		{#if p.isSelf}
			<StoryButton
				href="{resolve('/(app)/u/[username]/card.png', { username: p.user.username })}?format=story"
				file="vulu-{p.user.username}.png"
				title={name}
			/>
			<a href={resolve('settings')} class="btn-ghost">{m.nav.settings}</a>
		{:else}
			<form method="post" action={p.isFollowing ? '?/unfollow' : '?/follow'} use:enhance>
				{#if p.isFollowing}
					<button class="btn-ghost">{m.profile.followed} ✓</button>
				{:else}
					<button class="btn-accent">{m.profile.follow}</button>
				{/if}
			</form>
		{/if}
	</section>

	{#if !data.user}
		<!-- Sent to the comparison once signed up -->
		<SignUpPrompt
			title={m.prompt.profile(name)}
			text={m.prompt.profileText}
			back={`/u/${p.user.username}/compat`}
		/>
	{/if}

	{#if p.completed.length}
		<section aria-label={m.profile.completed} class="flex flex-wrap gap-3">
			{#each p.completed as c (c.type)}
				<div class="min-w-28 card px-4.5 py-3">
					<p class="font-display text-[28px] font-bold">{c.count}</p>
					<p class="text-[13px] text-muted">{m.cards.completed(c.type, c.count)}</p>
				</div>
			{/each}
		</section>
	{/if}

	{#each data.challenges as c (c.year)}
		<section aria-labelledby="challenge-{c.year}" class="flex max-w-xl flex-col gap-4">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<h2 id="challenge-{c.year}" class="h2">{m.challenge.title(c.year)}</h2>
				<ShareButton
					title={`${name} · ${m.challenge.title(c.year)}`}
					path={`/u/${p.user.username}?defi=${c.year}`}
					class="btn-ghost min-h-9 text-sm"
				/>
			</div>
			<ChallengeGoals goals={c.goals} />
		</section>
	{/each}

	{#if p.favorites.length}
		<section aria-labelledby="favorites" class="flex flex-col gap-5">
			<h2 id="favorites" class="h2">{m.library.favorites}</h2>
			{#if p.isSelf && favorites.length > 1}
				<p class="-mt-3 text-sm text-muted">{m.profile.favoritesHint}</p>
				<form bind:this={orderForm} method="post" action="?/orderFavorites" use:enhance hidden>
					<input type="hidden" name="order" value={ids(favorites)} />
				</form>
			{/if}
			<ul
				class="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-4"
				use:sortable={{
					disabled: !p.isSelf || favorites.length < 2,
					onmove: (from, to) => (favorites = moved(from, to)),
					ondrop: () => orderForm?.requestSubmit()
				}}
			>
				{#each favorites as f, index (f.mediaId)}
					<li
						class="relative flex flex-col gap-2 transition-[scale] data-dragging:z-10 data-dragging:scale-105 data-dragging:cursor-grabbing"
						animate:flip={{ duration: 200 }}
					>
						<a
							href={resolve('/(app)/media/[id]', { id: String(f.mediaId) })}
							class="group flex flex-col gap-1.5 text-sm text-ink no-underline hover:underline"
							use:workmenu={{ work: workOf(f), disabled: p.isSelf }}
						>
							<Poster src={f.posterUrl} title={f.title} class="w-full rounded-[10px] tile-frame" />
							<span class="leading-tight font-semibold">{f.title}</span>
							{#if f.score !== null}<span class="text-[13px] text-muted"
									>★ {toScale(f.score, scale)}/{scale}</span
								>{/if}
						</a>
						{#if p.isSelf && favorites.length > 1}
							<form method="post" action="?/orderFavorites" use:enhance class="flex gap-1">
								<button
									name="order"
									value={ids(moved(index, index - 1))}
									disabled={index === 0}
									aria-label={m.profile.favoriteEarlier(f.title)}
									class="grid size-8 cursor-pointer place-items-center rounded-full border border-line text-sm hover:border-muted disabled:cursor-default disabled:opacity-40"
									>←</button
								>
								<button
									name="order"
									value={ids(moved(index, index + 1))}
									disabled={index === favorites.length - 1}
									aria-label={m.profile.favoriteLater(f.title)}
									class="grid size-8 cursor-pointer place-items-center rounded-full border border-line text-sm hover:border-muted disabled:cursor-default disabled:opacity-40"
									>→</button
								>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if data.lists.length}
		<section aria-labelledby="lists" class="flex flex-col gap-5">
			<h2 id="lists" class="h2">{m.nav.lists}</h2>
			<ul class="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-5 gap-y-6">
				{#each data.lists as list (list.id)}
					<li><ListCard {list} /></li>
				{/each}
			</ul>
		</section>
	{/if}

	<section aria-labelledby="recent" class="flex flex-col gap-3">
		<h2 id="recent" class="h2">{m.profile.recent}</h2>
		{#if data.activity.length}
			<ActivityFeed items={data.activity} {scale} showUser={false} />
		{:else}
			<p class="text-muted">{m.profile.nothing}</p>
		{/if}
	</section>
</div>
