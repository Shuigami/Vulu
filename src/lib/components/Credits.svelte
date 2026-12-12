<script lang="ts">
	// Who made a work (#156) or an episode (#160): crew first (director, creators, authors), then
	// the cast, guest stars last. Photos are hot-linked from the provider; a missing one (Open
	// Library 404) shows the initial. Someone with a provider id opens their page (#159).
	import { resolve } from '$app/paths';
	import Avatar from '#lib/components/Avatar.svelte';
	import Spoiler from '#lib/components/Spoiler.svelte';
	import { edgefade } from '#lib/edgefade.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { Credits } from '#lib/server/providers/types.ts';

	let {
		credits,
		type,
		hideGuests = false
	}: {
		credits: Credits;
		type: string;
		/** Spoiler protection (#125): an unseen episode's guest stars are blurred. */
		hideGuests?: boolean;
	} = $props();
	const m = $derived(i18n.m);
	// The source of truth per type (CLAUDE.md), whose ids the credits carry
	const provider = $derived(
		type === 'anime' || type === 'manga' ? 'anilist' : type === 'book' ? 'openlibrary' : 'tmdb'
	);
	const people = $derived([
		...credits.crew.map((p) => ({
			...p,
			guest: false,
			role: p.roles.map((r) => m.media.crewRole[r]).join(', ')
		})),
		...credits.cast.map((p) => ({
			...p,
			guest: !!p.guest,
			// AniList: the character, voiced by someone; TMDB: the actor, playing someone
			role: p.role && type === 'anime' ? m.media.voicedBy(p.role) : p.role
		}))
	]);
</script>

{#snippet person(p: (typeof people)[number])}
	<Avatar src={p.image} name={p.name} class="size-[72px] text-2xl" />
	<span class="flex flex-col text-[13px] leading-tight">
		<span class="line-clamp-2 font-semibold group-hover:underline">{p.name}</span>
		{#if p.role}<span class="line-clamp-2 text-muted">{p.role}</span>{/if}
		{#if p.guest}<span class="text-xs font-semibold text-accent-ink">{m.people.guest}</span>{/if}
	</span>
{/snippet}

<section aria-labelledby="credits-title" class="flex flex-col gap-3.5">
	<h2 id="credits-title" class="h2">{m.media.credits(type)}</h2>
	<ul
		class="-mx-2 flex snap-x scroll-px-2 [scrollbar-width:thin] gap-3.5 overflow-x-auto px-2 pb-2"
		use:edgefade
	>
		{#each people as p, i (i)}
			<li class="w-[92px] shrink-0 snap-start">
				<Spoiler hidden={hideGuests && p.guest} class="rounded-xl">
					{#if p.id}
						<a
							href={resolve('/(app)/people/[provider]/[id]', { provider, id: p.id })}
							title={m.people.openPerson(p.name)}
							class="group flex flex-col items-center gap-2 text-center text-ink no-underline"
							>{@render person(p)}</a
						>
					{:else}
						<div class="flex flex-col items-center gap-2 text-center">{@render person(p)}</div>
					{/if}
				</Spoiler>
			</li>
		{/each}
	</ul>
</section>
