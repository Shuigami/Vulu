<script lang="ts">
	// What others did around the member (the bell): opened, everything on it is seen
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Avatar from '#lib/components/Avatar.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { postAction } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
	type Group = PageProps['data']['groups'][number];

	// New when the page opened: they keep their mark while it is read
	// svelte-ignore state_referenced_locally
	const fresh = new Set(data.groups.filter((g) => g.unread).map((g) => g.key));
	onMount(async () => {
		if (!fresh.size) return;
		const res = await postAction('?/seen', { readAt: data.readAt }).catch(() => null);
		if (res?.ok) await invalidateAll();
	});

	const name = (a: Group['actors'][number]) => a.displayName || a.username;
	const who = (g: Group) => {
		const [a, b] = g.actors;
		if (g.actors.length === 1) return name(a);
		return g.actors.length === 2
			? m.notify.two(name(a), name(b))
			: m.notify.more(name(a), g.actors.length - 1);
	};
	const href = (g: Group) =>
		g.eventId
			? resolve('/(app)/activity/[id]', { id: String(g.eventId) })
			: g.listId
				? resolve('/(app)/lists/[id]', { id: String(g.listId) })
				: g.mediaId
					? resolve('/(app)/media/[id]', { id: String(g.mediaId) })
					: resolve('/(app)/u/[username]', { username: g.actors[0].username });
</script>

<svelte:head><title>{m.bell.title} · Vulu</title></svelte:head>

<div class="mx-auto flex max-w-2xl flex-col gap-5">
	<div class="flex items-center justify-between gap-3">
		<h1 class="h2 text-[28px]">{m.bell.title}</h1>
		<a href={resolve('settings/notifications')} class="btn-ghost text-sm">{m.nav.settings}</a>
	</div>
	{#if data.groups.length}
		<ul class="flex flex-col gap-2">
			{#each data.groups as g (g.key)}
				<li
					class="relative flex items-start gap-3 card p-3.5 hover:border-muted {fresh.has(g.key)
						? 'border-accent/60'
						: ''}"
				>
					<span class="flex shrink-0 -space-x-3">
						{#each g.actors.slice(0, 2) as a (a.username)}
							<Avatar
								src={a.avatarUrl}
								name={name(a)}
								class="size-10 ring-2 ring-surface first:z-1"
							/>
						{/each}
					</span>
					<div class="min-w-0 flex-1">
						<!-- eslint-disable svelte/no-navigation-without-resolve -- href() builds on resolve() -->
						<a
							href={href(g)}
							class="text-[15px] text-ink no-underline after:absolute after:inset-0 after:rounded-2xl"
							><strong>{who(g)}</strong>
							{m.bell.did(g.kind, g.actors.length)}
							{#if g.title}<strong>{g.title}</strong>{/if}</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{#if g.text}<p class="mt-0.5 line-clamp-2 text-sm break-words text-muted">
								{g.kind === 'comment' ? m.search.quoted(g.text) : g.text}
							</p>{/if}
						<p class="mt-0.5 text-[13px] text-muted">
							{g.when}
							{#if fresh.has(g.key)}·
								<span class="font-semibold text-accent-ink">{m.bell.fresh}</span>{/if}
						</p>
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<div class="flex flex-col items-start gap-3 card p-5">
			<p class="text-muted">{m.bell.empty}</p>
			<a href={resolve('activity')} class="btn-ghost">{m.bell.find}</a>
		</div>
	{/if}
</div>
