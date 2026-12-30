<script lang="ts">
	// Someone's page (#159): who they are, then their works by role (one shelf each), marked with
	// the viewer's entry. Works not in the catalogue yet are imported when opened (MediaShelf).
	import Avatar from '#lib/components/Avatar.svelte';
	import MediaShelf from '#lib/components/MediaShelf.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import { statusName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { toScale } from '#lib/labels.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
	const person = $derived(data.person);
	const scale = $derived(data.ratingScale);
	let expanded = $state(false);

	const note = (w: (typeof person.groups)[number]['works'][number]) =>
		[
			w.year,
			w.character,
			w.status && statusName(m, w.status, w.type),
			w.score !== null && `★ ${toScale(w.score, scale)}/${scale}`
		]
			.filter(Boolean)
			.join(' · ');
	const shelf = (works: (typeof person.groups)[number]['works']) =>
		works.map((w) => ({ ...w, key: `${w.provider}:${w.externalId}`, note: note(w) }));
	const count = $derived(person.groups.reduce((n, g) => n + g.works.length, 0));
</script>

<Meta title={person.name} description={person.bio} image={person.image} type="profile" />

<div class="flex flex-col gap-8 sm:gap-10">
	<header class="flex flex-wrap items-center gap-5 sm:gap-8">
		<Avatar src={person.image} name={person.name} class="size-28 text-5xl sm:size-40 sm:text-6xl" />
		<div class="flex min-w-0 flex-[1_1_260px] flex-col gap-1.5">
			<h1
				class="font-display text-[28px] leading-[1.05] font-extrabold tracking-tight text-balance sm:text-[44px]"
			>
				{person.name}
			</h1>
			<p class="text-muted">
				{[
					person.groups.map((g) => m.people.role[g.role]).join(', '),
					person.birthday && m.people.born(person.birthday),
					m.people.works(count)
				]
					.filter(Boolean)
					.join(' · ')}
			</p>
		</div>
	</header>

	{#if person.bio}
		<section class="flex flex-col gap-3">
			<p id="bio" class="max-w-[64ch] whitespace-pre-line {expanded ? '' : 'line-clamp-5'}">
				{person.bio}
			</p>
			{#if person.bio.length > 400}
				<button
					type="button"
					aria-expanded={expanded}
					aria-controls="bio"
					class="min-h-8 cursor-pointer self-start text-sm font-semibold text-accent-ink"
					onclick={() => (expanded = !expanded)}>{expanded ? m.media.less : m.media.more}</button
				>
			{/if}
		</section>
	{/if}

	{#each person.groups as g (g.role)}
		<section aria-labelledby="role-{g.role}" class="flex flex-col gap-2.5 sm:gap-4">
			<h2 id="role-{g.role}" class="h2">
				{m.people.role[g.role]} <span class="text-muted">{g.works.length}</span>
			</h2>
			<MediaShelf items={shelf(g.works)} label={`${m.people.role[g.role]} · ${person.name}`} />
		</section>
	{:else}
		<p class="text-muted">{m.people.empty}</p>
	{/each}
</div>
