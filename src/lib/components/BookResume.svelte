<script lang="ts">
	// A book counted in pages in the home "Continue" row: the same card as the other works, but no +1
	// (nobody reads one page): the button there opens the page reached, typed in place, and what it
	// changed is shown with an undo for a few seconds.
	import { flushSync, onDestroy } from 'svelte';
	import { BookPlace } from '#lib/book-place.svelte.ts';
	import { chapterNow, type Chapter, type ChapterMark } from '#lib/book-progress.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { toScale, type MediaType } from '#lib/labels.ts';
	import { enqueue, isOffline, isQueued, queuedProgress } from '#lib/offline.svelte.ts';
	import { done } from '#lib/toast.svelte.ts';
	import Marquee from './Marquee.svelte';
	import PlaceField from './PlaceField.svelte';
	import Poster from './Poster.svelte';
	import Progress from './Progress.svelte';
	import TypeTag from './TypeTag.svelte';

	const m = $derived(i18n.m);

	type Props = {
		entry: {
			id: number;
			mediaId: number;
			title: string;
			type: MediaType;
			posterUrl: string | null;
			year: number | null;
			score: number | null;
			progress: number;
			progressSecondary: number;
			totalUnits: number | null;
			book: { chapters: Chapter[] | null; marks: ChapterMark[] | null } | null;
		};
		/** The viewer's score scale (5, 10, 100…). */
		scale: number;
		oncompleted: (score: number | null) => void;
		onundone: () => void;
	};
	let { entry, scale, oncompleted, onundone }: Props = $props();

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
	// The chapter being read when it is known, else what the other cards say
	const where = $derived(
		now.title
			? `${m.books.chapterShort(now.n)} · ${now.title}`
			: now.read > 0 || now.placed || entry.book?.marks
				? m.books.chapter(now.n)
				: [entry.year, entry.score !== null && `★ ${toScale(entry.score, scale)}/${scale}`]
						.filter(Boolean)
						.join(' · ')
	);
	let editing = $state(false);
	const edit = () => flushSync(() => (editing = true));
	function save(n: number) {
		if (n === at) return;
		if (!isOffline()) return place.set(n);
		enqueue({ entryId: entry.id, kind: 'progress', progress: n });
		done();
	}
</script>

{#snippet count()}
	<span class="min-w-0 flex-1 truncate text-[13px] text-muted tabular-nums"
		>{entry.totalUnits ? `/ ${entry.totalUnits}` : m.unit.book}</span
	>
{/snippet}

<!-- self-start: cards share the row's height, the poster keeps its 2:3 -->
<Poster
	src={entry.posterUrl}
	title={entry.title}
	type={entry.type}
	class="w-21 self-start rounded-[10px]"
/>
<div class="flex min-w-0 flex-1 flex-col gap-1">
	<div class="flex items-center"><TypeTag type={entry.type} /></div>
	<div aria-hidden="true">
		<Marquee class="text-[17px] leading-tight font-semibold text-ink group-hover:underline"
			>{entry.title}</Marquee
		>
	</div>
	<p class="flex min-h-5 min-w-0 items-center text-[13px]" aria-live="polite">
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
	<!-- As high as the button, so the card does not move when the field opens -->
	<div class="mt-auto flex min-h-11 items-center {editing ? 'relative z-10 gap-2' : 'gap-3'}">
		{#if editing}
			<PlaceField
				value={at}
				max={entry.totalUnits}
				label={m.books.editPlace(entry.title)}
				class="w-16"
				after={count}
				onsave={save}
				onclose={() => (editing = false)}
			/>
		{:else}
			<div class="flex min-w-0 flex-1 flex-col gap-1.5">
				{#if entry.totalUnits}
					<Progress value={at} max={entry.totalUnits} label={m.home.progress(entry.title)} />
				{/if}
				<button
					type="button"
					class="relative z-10 -mx-1 max-w-full cursor-pointer self-start truncate rounded-md px-1 text-left text-[13px] text-muted tabular-nums hover:bg-surface-2"
					aria-label={m.books.editPlace(entry.title)}
					onclick={edit}
					><strong class="font-semibold text-ink">{at}</strong>{entry.totalUnits
						? ` / ${entry.totalUnits}`
						: ''}
					{m.unit.book}</button
				>
			</div>
			<!-- Where the other cards have +1; the figure beside it does the same, so it is the one read out -->
			<button
				type="button"
				tabindex="-1"
				aria-hidden="true"
				class="relative z-10 btn-accent min-w-14"
				onclick={edit}
				><svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.2"
					stroke-linecap="round"
					stroke-linejoin="round"><path d="M5 19h4L19 9l-4-4L5 15z"></path></svg
				></button
			>
		{/if}
	</div>
</div>
