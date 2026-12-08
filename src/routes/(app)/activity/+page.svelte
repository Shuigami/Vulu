<script lang="ts">
	import { resolve } from '$app/paths';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { openSearch } from '#lib/search-ui.svelte.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import ActivityFeed from '#lib/components/ActivityFeed.svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.nav.activity} · Vulu</title></svelte:head>

<div class="flex flex-col gap-7">
	<div>
		<p class="eyebrow">{m.home.following}</p>
		<h1 class="sr-only">{m.nav.activity}</h1>
	</div>
	{#if data.items.length}
		<ActivityFeed items={data.items} scale={data.ratingScale} />
		{#if data.next}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
			<a
				href="{resolve('activity')}?before={encodeURIComponent(data.next)}"
				class="btn-ghost self-start">{m.activity.more}</a
			>
		{/if}
	{:else}
		<EmptyState kind="activity" title={m.empty.activityTitle} text={m.empty.activityText}>
			<button type="button" class="btn-accent" onclick={openSearch}>{m.empty.findMembers}</button>
		</EmptyState>
		{#if data.suggested.length}
			<section aria-labelledby="suggested" class="flex flex-col gap-3">
				<h2 id="suggested" class="h2">{m.empty.suggested}</h2>
				<ul class="grid [grid-template-columns:repeat(auto-fill,minmax(180px,1fr))] gap-3">
					{#each data.suggested as u (u.username)}
						<li>
							<a
								href={resolve('/(app)/u/[username]', { username: u.username })}
								class="flex items-center gap-3 card p-3 text-ink no-underline hover:border-muted"
							>
								<Avatar src={u.avatarUrl} name={u.displayName || u.username} />
								<span class="flex min-w-0 flex-col">
									<span class="truncate font-semibold">{u.displayName || u.username}</span>
									<span class="truncate text-[13px] text-muted">@{u.username}</span>
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</div>
