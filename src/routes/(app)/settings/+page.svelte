<script lang="ts">
	import { resolve } from '$app/paths';
	import { localeName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { SECTIONS, type SectionId } from './sections';
	import type { PageProps } from './$types';

	// The settings home (#186): one row per section with its current value
	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
	const values = $derived<Record<SectionId, string>>({
		profile: data.displayName || `@${data.username}`,
		account: data.email,
		privacy:
			m.settings.visibilities[data.profileVisibility === 'private' ? 'private' : 'public'].label,
		tracking: m.settings.outOf(data.ratingScale),
		notifications: data.notifications.releaseEmail ? m.settings.emailOn : m.settings.emailOff,
		appearance: `${m.settings.themes[data.theme]} · ${localeName[i18n.locale]}`,
		data: m.settings.dataRow,
		goals: m.settings.goalsOf(data.goals.count, data.goals.year)
	});
</script>

<div class="flex max-w-xl flex-col gap-5">
	<h1 class="h1">{m.nav.settings}</h1>
	<nav aria-label={m.settings.sectionsLabel}>
		<ul class="flex flex-col divide-y divide-line overflow-hidden card">
			{#each SECTIONS as s (s.id)}
				<li>
					<a
						href={resolve(`settings/${s.id}`)}
						class="flex min-h-14 items-center gap-3.5 px-4 py-3 text-ink no-underline hover:bg-line/40"
					>
						<svg
							viewBox="0 0 24 24"
							class="size-5 shrink-0 text-muted"
							fill="none"
							stroke="currentColor"
							stroke-width="1.8"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"><path d={s.icon} /></svg
						>
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="font-semibold">{m.settings.sections[s.id]}</span>
							<span class="truncate text-[13px] text-muted">{values[s.id]}</span>
						</span>
						<span aria-hidden="true" class="text-lg text-muted">›</span>
					</a>
				</li>
			{/each}
		</ul>
	</nav>
</div>
