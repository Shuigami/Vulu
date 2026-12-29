<script lang="ts">
	// Where the reader is in a book, set right on its page: the page (−1 / +1, typed in place, or the
	// ruler), the chapter it falls in, and "chapter done". Chapters come from the table of contents;
	// without one the reader says where each ends, and the ruler shows it. Finished books keep the
	// last line only (the copy, or the undo).
	import { flushSync, onDestroy } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { BookPlace } from '#lib/book-place.svelte.ts';
	import { chapterNow, pageAfter, type Chapter, type ChapterMark } from '#lib/book-progress.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { BookUnit } from '#lib/labels.ts';
	import { toastError } from '#lib/toast.svelte.ts';
	import ChapterSheet from './ChapterSheet.svelte';
	import PageRuler from './PageRuler.svelte';
	import PlaceField from './PlaceField.svelte';
	import Progress from './Progress.svelte';

	const m = $derived(i18n.m);

	type Props = {
		mediaId: number;
		entry: {
			progress: number;
			progressSecondary: number;
			status: string;
			chapterMarks: ChapterMark[] | null;
		};
		unit: BookUnit;
		/** The count in that unit, null when unknown. */
		total: number | null;
		/** The pages of the reader's copy, whatever they count in. */
		pages: number | null;
		chapters: Chapter[] | null;
		/** The reader's copy in a few words. */
		copy: string;
		oncopy: () => void;
		/** Another count for the reader's copy. */
		ontotal: (n: number) => void;
		oncompleted: (score: number | null) => void;
		onundone: () => void;
	};
	let {
		mediaId,
		entry,
		unit,
		total,
		pages,
		chapters,
		copy,
		oncopy,
		ontotal,
		oncompleted,
		onundone
	}: Props = $props();

	// One instance per work (keyed by the page)
	// svelte-ignore state_referenced_locally
	const place = new BookPlace({
		mediaId,
		unit: () => unit,
		saved: () => entry.progress,
		failed: () => m.home.progressFailed,
		oncompleted: (score) => oncompleted(score),
		onundone: () => onundone()
	});
	/** Saves what is still waiting (the status is about to change, the page to be left). */
	export const flush = () => place.flush();
	beforeNavigate(flush);
	onDestroy(flush);

	const at = $derived(place.page);
	const byChapter = $derived(unit === 'chapters');
	const over = $derived(entry.status === 'completed' && at === entry.progress);
	const now = $derived(
		byChapter
			? {
					placed: false,
					read: at,
					n: Math.min(at + 1, chapters?.length ?? Infinity),
					count: chapters?.length ?? null,
					title: chapters?.[at]?.title ?? '',
					since: null
				}
			: chapterNow({
					page: at,
					pages,
					chapters,
					marks: entry.chapterMarks,
					marker: entry.progressSecondary
				})
	);
	const last = $derived(!!now.count && now.n >= now.count);
	const marked = $derived(entry.chapterMarks?.some((k) => k.end === at) ?? false);
	const subtitle = $derived(
		now.count
			? now.title
			: marked
				? m.books.startsHere
				: now.since
					? m.books.since(now.since)
					: now.n === 1
						? m.books.sinceStart
						: ''
	);
	/** Nothing to end on the first page, nor twice on the same one. */
	const canEnd = $derived(byChapter || now.placed || last || (at > 0 && !marked));

	/** A chapter's name on the ruler; its number first, unless its title has one. */
	const label = (n: number, title = '') =>
		!title ? m.books.chapter(n) : /^(\d|chap)/i.test(title) ? title : `${n}. ${title}`;
	const starts = $derived(
		now.placed
			? chapters!.map((c, i) => ({
					page: pageAfter(i, pages, chapters)!,
					label: label(i + 1, c.title)
				}))
			: (entry.chapterMarks ?? [])
					.filter((k) => !now.count || k.n < now.count)
					.map((k) => ({ page: k.end, label: label(k.n + 1, chapters?.[k.n]?.title) }))
	);
	/** Two chapters starting on one page: the later one. */
	const distinct = $derived(starts.filter((s, i) => starts[i + 1]?.page !== s.page));

	const cap = (n: number) => Math.max(0, total ? Math.min(total, n) : n);
	/** Done with chapter `n`: to the page where the next one starts, or marked where they are. */
	function finishChapter(n: number) {
		if (now.count && n >= now.count) return finishBook();
		if (byChapter) return place.set(n);
		const page = now.placed ? pageAfter(n, pages, chapters) : null;
		if (page !== null) return place.set(page);
		place.act('mark', { op: now.count ? 'read' : 'end', n, page: at }, m.books.chapterFinished(n));
	}
	function finishBook() {
		if (total) place.set(total);
		else place.act('finish', {}, m.books.bookDone);
	}

	let editing = $state<'place' | 'total' | null>(null);
	/** Types the page in place; within a tap, so phones open their keyboard. */
	export const edit = () => flushSync(() => (editing = 'place'));
	/** A count below the page reached would move it back and finish the book: a typo, or the page first. */
	function saveTotal(n: number) {
		if (n === 0 || n === total) return;
		if (n < at) return toastError(m.books.totalTooLow(unit, at));
		flush();
		ontotal(n);
	}
	let sheet = $state(false);
	const gain = $derived(
		place.notice && (place.notice.label ?? m.books.changed(unit, place.notice.gain))
	);
</script>

<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'hidden') flush();
	}}
/>

{#snippet step(by: 1 | -1)}
	<button
		type="button"
		aria-label={by > 0 ? m.books.more : m.books.less}
		disabled={cap(at + by) === at}
		class="grid size-11 shrink-0 cursor-pointer place-items-center text-sm font-semibold tabular-nums disabled:cursor-default disabled:opacity-50"
		onclick={() => place.move(cap(at + by))}
		><span class="grid h-8 w-11 place-items-center rounded-xl border border-line bg-surface-2"
			>{by > 0 ? '+1' : '−1'}</span
		></button
	>
{/snippet}

{#if !over}
	<div class="flex flex-col" data-book-progress>
		<div class="flex min-h-11 items-center justify-between">
			{#if editing === 'place'}
				<div class="flex w-full items-center justify-center gap-2.5">
					<span aria-hidden="true" class="font-display text-lg font-bold"
						>{m.books.unitName(unit)}</span
					>
					<PlaceField
						value={at}
						max={total}
						label={byChapter ? m.books.editChapter : m.books.edit}
						class="w-21 font-display text-lg!"
						onsave={(n) => place.set(n)}
						onclose={() => (editing = null)}
					/>
				</div>
			{:else}
				{@render step(-1)}
				<button
					type="button"
					class="flex min-h-11 min-w-0 cursor-pointer items-center px-0.5"
					aria-label="{byChapter ? m.books.editChapter : m.books.edit}, {byChapter
						? m.books.chapter(at)
						: m.books.page(at)}"
					onclick={edit}
				>
					<span
						class="flex items-center gap-1.5 font-display text-lg leading-snug font-bold whitespace-nowrap tabular-nums"
						data-place
						>{byChapter ? m.books.chapter(at) : m.books.page(at)}<svg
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
						></span
					>
				</button>
				{@render step(1)}
			{/if}
		</div>

		<!-- The count, a button of its own under the page's: the two never overlap -->
		<div class="flex min-h-11 items-center justify-center gap-2.5">
			{#if editing === 'total'}
				<PlaceField
					value={total}
					max={null}
					label={m.books.copyTotal(unit)}
					class="w-21"
					onsave={saveTotal}
					onclose={() => (editing = null)}
				/>
			{:else}
				<button
					type="button"
					class="min-h-11 cursor-pointer px-3 text-sm text-muted tabular-nums underline decoration-dotted underline-offset-4 hover:text-ink"
					aria-label="{m.books.copyTotal(unit)}{total ? `, ${total}` : ''}"
					data-total
					onclick={() => flushSync(() => (editing = 'total'))}
					>{total
						? m.books.outOf(total, Math.round((at / total) * 100))
						: m.books.copyTotal(unit)}</button
				>
			{/if}
		</div>
	</div>

	{#if !byChapter}
		<div class="-mx-4">
			<PageRuler
				page={at}
				pages={total}
				starts={distinct}
				onmove={(n) => place.move(n)}
				onsettle={flush}
			/>
		</div>
	{:else if total}
		<Progress value={at} max={total} label={m.books.reached(unit)} />
	{/if}

	{#if !byChapter || chapters}
		<div class="flex items-center gap-2.5 rounded-xl bg-bg p-1 pl-3">
			<button
				type="button"
				class="min-h-11 min-w-0 flex-1 cursor-pointer text-left leading-tight"
				aria-haspopup="dialog"
				onclick={() => (sheet = true)}
			>
				<span class="flex items-center gap-1 text-[13px] text-muted"
					>{total && at >= total ? m.books.over : m.books.chapterOf(now.n, now.count)}<svg
						aria-hidden="true"
						width="16"
						height="16"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg
					></span
				>
				{#if subtitle}<span class="block truncate font-semibold">{subtitle}</span>{/if}
			</button>
			{#if canEnd && !(total && at >= total)}
				<button
					type="button"
					class="btn-accent shrink-0 px-3.5"
					onclick={() => finishChapter(now.n)}
					>{last
						? m.books.bookDone
						: now.placed || byChapter
							? m.books.chapterDone
							: m.books.chapterEnd}</button
				>
			{/if}
		</div>
	{/if}
{/if}

<!-- One line, always there: the copy, and for a few seconds the change just made -->
<div class="order-1 -mb-px flex min-h-11 items-center border-t border-line" aria-live="polite">
	{#if gain}
		<span class="mx-auto flex min-w-0 items-center gap-2 text-sm font-semibold text-success">
			<svg
				aria-hidden="true"
				width="18"
				height="18"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2.6"
				stroke-linecap="round"
				stroke-linejoin="round"
				class="shrink-0"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
			>
			<span class="truncate tabular-nums">{place.saved ? m.books.saved(gain) : gain}</span>
			<button
				type="button"
				class="min-h-11 shrink-0 cursor-pointer px-2.5 underline"
				onclick={() => place.undo()}>{m.books.undo}</button
			>
		</span>
	{:else}
		<button
			type="button"
			class="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-3 text-left text-sm"
			aria-haspopup="dialog"
			onclick={oncopy}
			><span class="shrink-0">{m.books.copy}</span><span
				class="ml-auto flex min-w-0 items-center gap-1 text-muted"
				><span class="truncate">{copy}</span><svg
					aria-hidden="true"
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="shrink-0"><path d="m9 6 6 6-6 6"></path></svg
				></span
			></button
		>
	{/if}
</div>

{#if sheet}
	<ChapterSheet
		page={at}
		pages={byChapter && !(pages && chapters?.every((c) => c.at !== null)) ? null : pages}
		percent={pages && (byChapter ? entry.progressSecondary : at)
			? Math.round(((byChapter ? entry.progressSecondary : at) / pages) * 100)
			: 0}
		{chapters}
		starts={now.placed || (byChapter && pages)
			? (chapters?.map((_, i) => pageAfter(i, pages, chapters)) ?? null)
			: null}
		marks={entry.chapterMarks ?? []}
		n={now.n}
		read={now.read}
		onread={finishChapter}
		onpercent={(p) => {
			const page = Math.round((p / 100) * pages!);
			if (byChapter) place.act('place', { unit: 'pages', progress: page }, m.books.page(page));
			else place.set(page);
		}}
		onnumber={(n) => place.act('mark', { op: 'number', n, page: at }, m.books.renumbered(n))}
		onremove={(n) => place.act('mark', { op: 'remove', n, page: at }, m.books.markRemoved)}
		onfinish={finishBook}
		onclose={() => (sheet = false)}
	/>
{/if}
