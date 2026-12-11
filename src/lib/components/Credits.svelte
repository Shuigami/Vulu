<script lang="ts">
	// Who made a work (#156): crew first (director, creators, authors), then the cast. Photos are
	// hot-linked from the provider; a missing one (Open Library 404) shows the initial.
	import Avatar from '#lib/components/Avatar.svelte';
	import { edgefade } from '#lib/edgefade.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { Credits } from '#lib/server/providers/types.ts';

	let { credits, type }: { credits: Credits; type: string } = $props();
	const m = $derived(i18n.m);
	const people = $derived([
		...credits.crew.map((p) => ({
			...p,
			role: p.roles.map((r) => m.media.crewRole[r]).join(', ')
		})),
		...credits.cast.map((p) => ({
			...p,
			// AniList: the character, voiced by someone; TMDB: the actor, playing someone
			role: p.role && type === 'anime' ? m.media.voicedBy(p.role) : p.role
		}))
	]);
</script>

<section aria-labelledby="credits-title" class="flex flex-col gap-3.5">
	<h2 id="credits-title" class="h2">{m.media.credits(type)}</h2>
	<ul
		class="-mx-2 flex snap-x scroll-px-2 [scrollbar-width:thin] gap-3.5 overflow-x-auto px-2 pb-2"
		use:edgefade
	>
		{#each people as p, i (i)}
			<li class="flex w-[92px] shrink-0 snap-start flex-col items-center gap-2 text-center">
				<Avatar src={p.image} name={p.name} class="size-[72px] text-2xl" />
				<span class="flex flex-col text-[13px] leading-tight">
					<span class="line-clamp-2 font-semibold">{p.name}</span>
					{#if p.role}<span class="line-clamp-2 text-muted">{p.role}</span>{/if}
				</span>
			</li>
		{/each}
	</ul>
</section>
