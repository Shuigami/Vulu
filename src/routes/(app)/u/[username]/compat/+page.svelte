<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import Avatar from '#lib/components/Avatar.svelte';
	import Meta from '#lib/components/Meta.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import { workmenu, workOf } from '#lib/work-menu.svelte.ts';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import SignUpPrompt from '#lib/components/SignUpPrompt.svelte';
	import StoryButton from '#lib/components/StoryButton.svelte';
	import { toScale } from '#lib/labels.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data }: PageProps = $props();
	const other = $derived(data.other);
	const me = $derived(data.me);
	const r = $derived(data.result);
	const scale = $derived(data.ratingScale);
	const sharePath = $derived(me ? `/u/${other.username}/compat?avec=${me.username}` : '');
	const back = $derived(page.url.pathname + page.url.search);
	const score = (s: number) => `${toScale(s, scale)}/${scale}`;
</script>

<Meta
	title={me ? `${me.name} & ${other.name}` : m.compat.with(other.name)}
	description={r?.percent != null
		? m.compat.summary(r.percent, r.shared, data.verdict ?? '')
		: m.compat.invite(other.name)}
	card={me
		? `${sharePath.replace('/compat?', '/compat/card.png?')}`
		: `/u/${other.username}/card.png`}
/>

<div class="flex flex-col items-center gap-8 text-center">
	<div class="flex items-center">
		{#if me}<Avatar
				src={me.avatarUrl}
				name={me.name}
				class="size-20 text-3xl ring-4 ring-bg"
			/>{/if}
		<Avatar
			src={other.avatarUrl}
			name={other.name}
			class="size-20 text-3xl ring-4 ring-bg {me ? '-ml-5' : ''}"
		/>
	</div>
	<p class="eyebrow">
		{me
			? `${data.isViewer ? m.compat.you : me.name} & ${other.name}`
			: `${m.compat.you} & ${other.name}`}
	</p>

	{#if !me}
		<!-- Signed out: the score is hidden behind sign-up -->
		<p
			class="font-display text-[96px] leading-none font-extrabold text-accent-ink blur-md select-none"
			aria-hidden="true"
		>
			87 %
		</p>
		<p class="max-w-md text-lg">
			{m.compat.teaser(other.name)}
		</p>
		<div class="flex flex-wrap justify-center gap-2">
			<!-- eslint-disable svelte/no-navigation-without-resolve -- query on a resolved path -->
			<a
				href={`${resolve('signup')}?redirectTo=${encodeURIComponent(back)}`}
				class="btn-accent px-6">{m.signup.submit}</a
			>
			<a href={`${resolve('login')}?redirectTo=${encodeURIComponent(back)}`} class="btn-ghost"
				>{m.nav.signIn}</a
			>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>
	{:else if !r}
		<p class="text-muted">{m.compat.self}</p>
	{:else if r.percent === null}
		<p class="font-display text-[40px] leading-tight font-extrabold">
			{m.cards.notEnough}
		</p>
		<p class="max-w-md text-muted">
			{m.compat.tooFew(r.shared)}
		</p>
	{:else}
		<div class="flex flex-col items-center gap-2">
			<p
				class="font-display text-[96px] leading-none font-extrabold text-accent-ink sm:text-[140px]"
			>
				{r.percent}&nbsp;%
			</p>
			<p class="font-display text-2xl font-bold">{data.verdict}</p>
			<p class="text-sm text-muted">{m.compat.over(r.shared)}</p>
		</div>
	{/if}

	{#if me && r}
		<div class="flex flex-wrap justify-center gap-2">
			<ShareButton title={`${me.name} & ${other.name}`} path={sharePath} class="btn-accent" />
			<StoryButton
				href="{resolve('/(app)/u/[username]/compat/card.png', {
					username: other.username
				})}?avec={encodeURIComponent(me.username)}&format=story"
				file="vulu-{me.username}-{other.username}.png"
				title={`${me.name} & ${other.name}`}
			/>
			<a href={resolve('/(app)/u/[username]', { username: other.username })} class="btn-ghost"
				>{m.compat.profileOf(other.name)}</a
			>
		</div>
	{/if}
</div>

{#if me && !data.user}
	<!-- Someone's shared comparison: the visitor's own one once signed up -->
	<div class="mt-10">
		<SignUpPrompt
			title={m.prompt.compat(other.name)}
			text={m.prompt.compatText}
			back={`/u/${other.username}/compat`}
		/>
	</div>
{/if}

{#if r?.loved.length}
	<section aria-labelledby="loved" class="mt-12 flex flex-col gap-5">
		<h2 id="loved" class="h2">{m.compat.loved}</h2>
		<ul class="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-4">
			{#each r.loved as l (l.mediaId)}
				<li>
					<a
						href={resolve('/(app)/media/[id]', { id: String(l.mediaId) })}
						class="group flex flex-col gap-1.5 text-sm text-ink no-underline"
						use:workmenu={{ work: workOf(l) }}
					>
						<Poster src={l.posterUrl} title={l.title} class="w-full rounded-[10px] tile-frame" />
						<span class="leading-tight font-semibold group-hover:underline">{l.title}</span>
						<span class="text-[13px] text-muted">★ {score(l.a)} · ★ {score(l.b)}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if me && r?.clashes.length}
	<section aria-labelledby="clashes" class="mt-12 flex flex-col gap-4">
		<h2 id="clashes" class="h2">{m.compat.clashes}</h2>
		<ul class="flex flex-col gap-3">
			{#each r.clashes as c (c.mediaId)}
				<li class="flex items-center gap-4 card p-3" use:workmenu={{ work: workOf(c) }}>
					<Poster src={c.posterUrl} title={c.title} class="w-12 rounded-lg" />
					<a
						href={resolve('/(app)/media/[id]', { id: String(c.mediaId) })}
						class="min-w-0 flex-1 font-semibold text-ink">{c.title}</a
					>
					<span class="text-right text-sm">
						<span class="block"
							>{m.compat.scoreOf(data.isViewer ? m.compat.you : me.name, score(c.a))}</span
						>
						<span class="block text-muted">{m.compat.scoreOf(other.name, score(c.b))}</span>
					</span>
				</li>
			{/each}
		</ul>
	</section>
{/if}
