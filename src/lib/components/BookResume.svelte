<script lang="ts">
	// A book counted in pages in the home "Continue" row: no +1 (nobody reads one page), but the page
	// typed in place, and what it changed with an undo for a few seconds.
	import { flushSync, onDestroy } from 'svelte';
	import { BookPlace } from '#lib/book-place.svelte.ts';
	import { chapterNow, type Chapter, type ChapterMark } from '#lib/book-progress.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { MediaType } from '#lib/labels.ts';
	import { enqueue, isOffline, isQueued, queuedProgress } from '#lib/offline.svelte.ts';
	import { done } from '#lib/toast.svelte.ts';
	import Marquee from './Marquee.svelte';
	import PlaceField from './PlaceField.svelte';
	import Poster from './Poster.svelte';
	import Progress from './Progress.svelte';

	const m = $derived(i18n.m);

	type Props = {
		entry: {
			id: number;
			mediaId: number;
			title: string;
			type: MediaType;
			posterUrl: string | null;
			progress: number;
			progressSecondary: number;
			totalUnits: number | null;
			book: { chapters: Chapter[] | null; marks: ChapterMark[] | null } | null;
		};
		oncompleted: (score: number | null) => void;
		onundone: () => void;
	};
	let { entry, oncompleted, onundone }: Props = $props();

	// One instance per entry (keyed row)
	// svelte-ignore state_referenced_locally
	const place = new BookPlace({
		mediaId: entry.mediaId,
		unit: () => 'pages',
		saved: () => entry.progress,
		failed: () => m.home.progressFailed,
		oncompleted: (score) => oncompleted(score),
		onundone: () => onundone()
	});
	onDestroy(() => place.flush());

	// Typed without a connection (#133): shown until the sync says otherwise
	const at = $derived(queuedProgress(entry.id)?.progress ?? place.page);
	const now = $derived(
		chapterNow({
			page: at,
			pages: entry.totalUnits,
			chapters: entry.book?.chapters ?? null,
			marks: entry.book?.marks,
			marker: entry.progressSecondary
		})
	);
	const where = $derived(
		now.title
			? `${m.books.chapterShort(now.n)} · ${now.title}`
			: now.read > 0 || now.placed || entry.book?.marks
				? m.books.chapter(now.n)
				: entry.totalUnits
					? m.books.outOf(entry.totalUnits, Math.round((at / entry.totalUnits) * 100))
					: ''
	);
	let editing = $state(false);
	function save(n: number) {
		if (n === at) return;
		if (!isOffline()) return place.set(n);
		enqueue({ entryId: entry.id, kind: 'progress', progress: n });
		done();
	}
</script>

<Poster
	src={entry.posterUrl}
	title={entry.title}
	type={entry.type}
	class="w-12 shrink-0 rounded-[10px]"
/>
<div class="flex min-w-0 flex-1 flex-col">
	<div aria-hidden="true">
		<Marquee class="leading-snug font-bold text-ink group-hover:underline">{entry.title}</Marquee>
	</div>
	<p class="mb-2 flex min-h-5 min-w-0 items-center text-sm" aria-live="polite">
		{#if place.notice}
			<span class="truncate font-semibold text-success tabular-nums"
				>{m.books.changed('pages', place.notice.gain)}</span
			>
			<button
				type="button"
				class="relative z-10 -my-3 min-h-11 shrink-0 cursor-pointer px-2 font-semibold text-success underline"
				onclick={() => place.undo()}>{m.books.undo}</button
			>
		{:else if isQueued(entry.id)}
			<span class="truncate text-accent-ink" data-pending-sync>{m.offline.pending}</span>
		{:else}
			<span class="truncate text-muted tabular-nums">{where}</span>
		{/if}
	</p>
	{#if entry.totalUnits}
		<Progress value={at} max={entry.totalUnits} label={m.home.progress(entry.title)} />
	{/if}
</div>
<div class="relative z-10 flex shrink-0 items-center">
	{#if editing}
		<PlaceField
			value={at}
			max={entry.totalUnits}
			label={m.books.editPlace(entry.title)}
			class="w-15"
			onsave={save}
			onclose={() => (editing = false)}
		/>
	{:else}
		<button
			type="button"
			class="btn-ghost gap-1.5 px-3 tabular-nums"
			aria-label={m.books.editPlace(entry.title)}
			onclick={() => flushSync(() => (editing = true))}
			>{m.books.marker('pages', at)}<svg
				aria-hidden="true"
				width="16"
				height="16"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				class="text-accent-ink"><path d="M5 19h4L19 9l-4-4L5 15z"></path></svg
			></button
		>
	{/if}
</div>
