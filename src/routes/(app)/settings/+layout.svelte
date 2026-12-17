<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { SECTIONS } from './sections';

	// Settings (#186): the home lists the sections; a section has the menu beside it on wide
	// screens, a way back on phones
	let { children } = $props();
	const m = $derived(i18n.m);
	const current = $derived(SECTIONS.find((s) => page.url.pathname.endsWith(`/settings/${s.id}`)));
</script>

<svelte:head
	><title>{current ? `${m.settings.sections[current.id]} · ` : ''}{m.nav.settings} · Vulu</title
	></svelte:head
>

{#if current}
	<div class="flex gap-8">
		<nav aria-label={m.settings.sectionsLabel} class="hidden w-52 shrink-0 sm:block">
			<ul class="sticky top-20 flex flex-col gap-0.5">
				{#each SECTIONS as s (s.id)}
					<li>
						<a
							href={resolve(`settings/${s.id}`)}
							aria-current={s === current ? 'page' : undefined}
							class="flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm no-underline {s ===
							current
								? 'bg-surface font-semibold text-ink'
								: 'text-muted hover:text-ink'}"
						>
							<svg
								viewBox="0 0 24 24"
								class="size-[18px] shrink-0"
								fill="none"
								stroke="currentColor"
								stroke-width="1.8"
								stroke-linecap="round"
								stroke-linejoin="round"
								aria-hidden="true"><path d={s.icon} /></svg
							>
							{m.settings.sections[s.id]}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
		<div class="flex max-w-xl min-w-0 flex-1 flex-col gap-5">
			<a
				href={resolve('settings')}
				class="-mb-1 flex min-h-10 items-center gap-1 self-start text-sm text-muted no-underline sm:hidden"
				><span aria-hidden="true">‹</span> {m.nav.settings}</a
			>
			<h1 class="h1">{m.settings.sections[current.id]}</h1>
			{@render children()}
		</div>
	</div>
{:else}
	{@render children()}
{/if}
