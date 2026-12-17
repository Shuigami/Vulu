<script lang="ts">
	import { blankOnError } from '#lib/img.ts';
	import type { WatchOption, WatchProviders } from '#lib/server/providers/types.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	/**
	 * Where to watch a work (#183): TMDB's offers in France (JustWatch's data, credited as TMDB
	 * requires), else AniList's streaming links. Nothing when neither knows.
	 */
	let {
		tmdb,
		streaming = []
	}: { tmdb: Promise<WatchProviders | null>; streaming?: WatchOption[] } = $props();

	const KINDS = ['stream', 'free', 'rent', 'buy'] as const;
</script>

{#snippet block(options: WatchOption[], credit: string | null)}
	<!-- eslint-disable svelte/no-navigation-without-resolve -- links to the services and TMDB -->
	<section aria-labelledby="watch-title" class="flex flex-col gap-3">
		<h2 id="watch-title" class="h2">{m.media.watch}</h2>
		<dl class="flex flex-col gap-3">
			{#each KINDS.filter((k) => options.some((o) => o.kind === k)) as kind (kind)}
				<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
					<dt class="w-24 shrink-0 text-sm text-muted">{m.media.watchKind[kind]}</dt>
					<dd class="flex flex-wrap gap-2">
						{#each options.filter((o) => o.kind === kind) as o (o.name)}
							<a
								href={o.url}
								target="_blank"
								rel="noopener noreferrer"
								class="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface py-1.5 pr-3 pl-1.5 text-sm no-underline hover:border-ink/30"
							>
								{#if o.logo}
									<img
										src={o.logo}
										alt=""
										width="32"
										height="32"
										loading="lazy"
										class="size-8 rounded-lg bg-line object-cover"
										use:blankOnError
									/>
								{/if}
								{o.name}
							</a>
						{/each}
					</dd>
				</div>
			{/each}
		</dl>
		{#if credit}
			<a href={credit} target="_blank" rel="noopener noreferrer" class="text-xs text-muted"
				>{m.media.justWatch}</a
			>
		{/if}
	</section>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{/snippet}

{#await tmdb}
	{#if streaming.length}{@render block(streaming, null)}{/if}
{:then found}
	{#if found?.options.length}
		{@render block(found.options, found.link)}
	{:else if streaming.length}
		{@render block(streaming, null)}
	{/if}
{/await}
