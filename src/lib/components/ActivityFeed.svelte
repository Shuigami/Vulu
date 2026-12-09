<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import Avatar from '#lib/components/Avatar.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import { COMMENT_MAX, REACTIONS, toScale } from '#lib/labels.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { MediaType } from '#lib/labels.ts';

	const m = $derived(i18n.m);

	type Item = {
		key: string;
		id: number;
		username: string;
		name: string;
		avatarUrl: string | null;
		mediaId: number;
		title: string;
		type: MediaType;
		posterUrl: string | null;
		verb: string;
		score: number | null;
		when: string;
		reactions: { emoji: string; count: number; mine: boolean }[];
		comments: {
			id: number;
			username: string;
			name: string;
			avatarUrl: string | null;
			body: string;
			when: string;
			canDelete: boolean;
		}[];
	};
	let {
		items,
		scale,
		showUser = true,
		open = false
	}: { items: Item[]; scale: number; showUser?: boolean; open?: boolean } = $props();

	const signedIn = $derived(!!page.data.user);
	// Comments left open stay open when the feed reloads after a post
	const opened = new SvelteSet<number>();
	// Reactions and comments post to the event's page (#80); the feed reloads in place
	const action = (id: number, name: string) =>
		`${resolve('/(app)/activity/[id]', { id: String(id) })}?/${name}`;
	// Stay on the feed: SvelteKit would otherwise navigate to the event's page
	const stay: SubmitFunction =
		({ formElement }) =>
		async ({ update }) => {
			formElement.closest('details.picker')?.removeAttribute('open');
			await update({ navigate: false });
		};
</script>

<ul class="flex flex-col divide-y divide-line">
	{#each items as i (i.key)}
		{@const media = resolve('/(app)/media/[id]', { id: String(i.mediaId) })}
		{@const profile = resolve('/(app)/u/[username]', { username: i.username })}
		{@const mine = i.reactions.find((r) => r.mine)?.emoji}
		<li class="flex flex-col gap-2 py-3">
			<div class="flex items-center gap-3.5">
				{#if showUser}
					<a href={profile} tabindex="-1" aria-hidden="true"
						><Avatar src={i.avatarUrl} name={i.name} /></a
					>
				{/if}
				<p class="min-w-0 flex-1 text-sm leading-snug">
					{#if showUser}
						<a href={profile} class="font-semibold text-ink no-underline hover:underline"
							>{i.name}</a
						>
					{/if}
					<span class="text-muted">{i.verb}</span>
					<a
						href={media}
						class="font-semibold text-ink no-underline hover:underline"
						use:workmenu={{ work: workOf(i) }}>{i.title}</a
					>
					{#if i.score !== null}<span class="whitespace-nowrap text-accent-ink"
							>★ {toScale(i.score, scale)}/{scale}</span
						>{/if}
					<a
						href={resolve('/(app)/activity/[id]', { id: String(i.id) })}
						class="block text-[13px] text-muted no-underline hover:underline">{i.when}</a
					>
				</p>
				<a href={media} tabindex="-1" aria-hidden="true" use:workmenu={{ work: workOf(i) }}>
					<Poster src={i.posterUrl} title={i.title} class="w-10 rounded-md" />
				</a>
			</div>

			<div class="flex flex-wrap items-center gap-1.5 {showUser ? 'pl-[50px]' : ''}">
				{#each i.reactions as r (r.emoji)}
					<form method="post" action={action(i.id, 'react')} use:enhance={stay}>
						<!-- Pressing one's own reaction removes it -->
						<input type="hidden" name="emoji" value={r.mine ? '' : r.emoji} />
						<button
							disabled={!signedIn}
							aria-pressed={r.mine}
							aria-label={m.feed.reaction(r.emoji, r.count)}
							class="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[13px] tabular-nums disabled:cursor-default {r.mine
								? 'border-accent bg-accent/15'
								: 'border-line hover:border-muted'}"
							><span aria-hidden="true">{r.emoji}</span>{r.count}</button
						>
					</form>
				{/each}
				{#if signedIn}
					<details class="picker relative">
						<summary
							class="grid min-h-8 cursor-pointer list-none place-items-center rounded-full border border-line px-2.5 text-[13px] text-muted hover:border-muted hover:text-ink [&::-webkit-details-marker]:hidden"
							>{m.feed.react}</summary
						>
						<form
							method="post"
							action={action(i.id, 'react')}
							use:enhance={stay}
							class="absolute top-full left-0 z-20 mt-1 flex gap-0.5 card p-1 shadow-lg"
						>
							{#each REACTIONS as e (e)}
								<button
									name="emoji"
									value={e === mine ? '' : e}
									aria-pressed={e === mine}
									aria-label={m.feed.reactWith(e)}
									class="grid size-10 cursor-pointer place-items-center rounded-full text-xl hover:bg-surface-2 {e ===
									mine
										? 'bg-accent/15'
										: ''}">{e}</button
								>
							{/each}
						</form>
					</details>
				{/if}
				{#if signedIn || i.comments.length}
					<details
						class="group open:basis-full"
						open={open || opened.has(i.id)}
						ontoggle={(e) => (e.currentTarget.open ? opened.add(i.id) : opened.delete(i.id))}
					>
						<summary
							class="inline-grid min-h-8 cursor-pointer list-none place-items-center rounded-full border border-line px-2.5 text-[13px] text-muted hover:border-muted hover:text-ink [&::-webkit-details-marker]:hidden"
							>{i.comments.length ? m.feed.comments(i.comments.length) : m.feed.comment}</summary
						>
						<div class="mt-2 flex flex-col gap-2.5">
							{#each i.comments as c (c.id)}
								<div class="flex gap-2.5">
									<a
										href={resolve('/(app)/u/[username]', { username: c.username })}
										tabindex="-1"
										aria-hidden="true"><Avatar src={c.avatarUrl} name={c.name} class="size-7" /></a
									>
									<div class="min-w-0 flex-1 rounded-xl bg-surface-2 px-3 py-2 text-sm">
										<p class="flex flex-wrap items-baseline gap-x-2">
											<a
												href={resolve('/(app)/u/[username]', { username: c.username })}
												class="font-semibold text-ink no-underline hover:underline">{c.name}</a
											>
											<span class="text-[12px] text-muted">{c.when}</span>
										</p>
										<p class="break-words whitespace-pre-line">{c.body}</p>
									</div>
									{#if c.canDelete}
										<form method="post" action={action(i.id, 'deleteComment')} use:enhance={stay}>
											<input type="hidden" name="commentId" value={c.id} />
											<button
												aria-label={m.feed.deleteComment}
												title={m.feed.deleteComment}
												class="grid size-8 cursor-pointer place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
												>×</button
											>
										</form>
									{/if}
								</div>
							{/each}
							{#if signedIn}
								<form
									method="post"
									action={action(i.id, 'comment')}
									use:enhance={stay}
									class="flex gap-2"
								>
									<input
										name="body"
										required
										maxlength={COMMENT_MAX}
										autocomplete="off"
										placeholder={m.feed.placeholder}
										aria-label={m.feed.comment}
										class="field min-h-10 min-w-0 flex-1 text-sm"
									/>
									<button class="btn-ghost min-h-10 text-sm">{m.feed.send}</button>
								</form>
							{/if}
						</div>
					</details>
				{/if}
			</div>
		</li>
	{/each}
</ul>
