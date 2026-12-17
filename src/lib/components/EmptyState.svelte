<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Which page is empty: picks the drawing. */
	export type EmptyKind = 'library' | 'calendar' | 'lists' | 'activity' | 'stats' | 'history';

	/**
	 * An empty page (#131): a small drawing, what is missing, and one or two ways to fill it
	 * (`children`: links and buttons, the first one as `btn-accent`).
	 */
	let {
		kind,
		title,
		text,
		children
	}: { kind: EmptyKind; title: string; text: string; children?: Snippet } = $props();

	/** 24×24 stroke paths, drawn in the accent on a soft disc. */
	const ICONS: Record<EmptyKind, string> = {
		library: 'M4 19V6a1 1 0 0 1 1-1h3v14M8 19V4h4v15M12 19l3-14 4 1-3 14zM3 19h18',
		calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15h2M13 15h2',
		lists: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
		activity:
			'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M22 20a6 6 0 0 0-5-5.9',
		stats: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
		history: 'M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 7v5l3 3'
	};
</script>

<!-- Phones (#177): a small drawing beside the title, the actions on one scrolling row -->
<div class="flex items-start gap-4 card p-4 sm:items-center sm:gap-6 sm:p-6">
	<svg
		aria-hidden="true"
		viewBox="0 0 88 88"
		fill="none"
		class="size-12 shrink-0 text-accent-ink sm:size-[88px]"
	>
		<circle cx="44" cy="46" r="34" class="fill-accent/15" />
		<circle cx="73" cy="17" r="4" class="fill-accent/50" />
		<circle cx="13" cy="70" r="3" class="fill-accent/35" />
		<path d="M70 70l3 3m0-3-3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
		<g transform="translate(26 28) scale(1.5)">
			<path
				d={ICONS[kind]}
				stroke="currentColor"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</g>
	</svg>
	<div class="flex min-w-0 flex-1 flex-col items-start gap-3 sm:gap-4">
		<div class="flex flex-col gap-1">
			<p class="font-display text-lg font-bold">{title}</p>
			<p class="max-w-[56ch] text-sm text-muted">{text}</p>
		</div>
		{#if children}
			<div
				class="-mx-4 flex max-w-[calc(100%+2rem)] gap-2 self-stretch overflow-x-auto px-4 pb-1 *:shrink-0 sm:mx-0 sm:max-w-none sm:flex-wrap sm:self-auto sm:overflow-visible sm:px-0 sm:pb-0"
			>
				{@render children()}
			</div>
		{/if}
	</div>
</div>
