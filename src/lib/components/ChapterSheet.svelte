<script lang="ts">
	// The chapters of a book, from its tracking card: by name, a tap says "I finished this one"; or
	// the ones the reader marked themselves, to correct. Below, what an e-reader shows (a percentage).
	import { tick } from 'svelte';
	import type { Chapter, ChapterMark } from '#lib/book-progress.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import Sheet from './Sheet.svelte';

	const m = $derived(i18n.m);

	type Props = {
		page: number;
		/** The book's pages, for the percentage; null: not offered. */
		pages: number | null;
		percent: number;
		chapters: Chapter[] | null;
		/** The page where each chapter starts, when known. */
		starts: (number | null)[] | null;
		marks: ChapterMark[];
		/** The chapter being read, and how many are done. */
		n: number;
		read: number;
		onread: (n: number) => void;
		onpercent: (p: number) => void;
		onnumber: (n: number) => void;
		onremove: (n: number) => void;
		onfinish: () => void;
		onclose: () => void;
	};
	let {
		page,
		pages,
		percent,
		chapters,
		starts,
		marks,
		n,
		read,
		onread,
		onpercent,
		onnumber,
		onremove,
		onfinish,
		onclose
	}: Props = $props();

	const lowest = $derived(marks.length ? n - marks[0].n + 1 : 1);
	const since = $derived(marks.findLast((k) => k.end <= page)?.end ?? null);
	const number = (v: string, min: number, max: number) => {
		const x = Number(v);
		return v.trim() && Number.isInteger(x) && x >= min && x <= max ? x : null;
	};
	let list = $state<HTMLOListElement>();
	// A long list opens on the chapter being read
	$effect(() => {
		void tick().then(() => {
			const row = list?.querySelector<HTMLElement>('[data-now]');
			if (list && row) list.scrollTop = row.offsetTop - list.offsetTop - 88;
		});
	});
	const FIELD = 'field w-15 px-1 text-center font-semibold tabular-nums';
</script>

<Sheet title={chapters ? m.books.whichChapter : m.books.myChapters} {onclose}>
	{#snippet children(close)}
		{#if chapters}
			<ol
				bind:this={list}
				data-sheet-scroll
				data-no-haptic
				class="-mx-4 max-h-[50dvh] overflow-y-auto overscroll-contain px-4"
			>
				{#each chapters as c, i (i)}
					{@const isNow = i + 1 === n && read < chapters.length}
					{@const done = i < read}
					<li data-now={isNow ? '' : undefined}>
						<button
							type="button"
							class="flex min-h-11 w-full cursor-pointer items-center gap-2.5 text-left"
							aria-label={m.books.readUpTo(i + 1, c.title || m.books.chapter(i + 1))}
							aria-current={isNow ? 'true' : undefined}
							onclick={() => {
								close();
								onread(i + 1);
							}}
						>
							<span class="grid size-4.5 shrink-0 place-items-center text-book"
								>{#if done}<svg
										aria-hidden="true"
										width="18"
										height="18"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2.6"
										stroke-linecap="round"
										stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
									>{:else if isNow}<span class="size-2 rounded-full bg-accent"></span>{/if}</span
							>
							<span
								class="min-w-0 flex-1 truncate {isNow
									? 'font-bold'
									: done
										? 'text-muted'
										: 'font-medium'}">{c.title || m.books.chapter(i + 1)}</span
							>
							{#if starts?.[i] != null}<span class="text-[13px] text-muted tabular-nums"
									>{m.books.marker('pages', Math.max(1, starts[i]!))}</span
								>{/if}
						</button>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="text-sm text-muted">{m.books.myChaptersHelp}</p>
			<ol
				data-sheet-scroll
				data-no-haptic
				class="-mx-4 max-h-[50dvh] overflow-y-auto overscroll-contain px-4"
			>
				{#each marks as k, i (k.end)}
					{@const from = i ? marks[i - 1].end + 1 : 1}
					<li class="flex min-h-11 items-center gap-2.5">
						<span class="flex-1 {k.end <= page ? '' : 'text-muted'}">{m.books.chapter(k.n)}</span>
						<span class="text-[13px] text-muted tabular-nums"
							>{i || k.n === 1
								? m.books.chapterRange(from, k.end)
								: m.books.chapterUntil(k.end)}</span
						>
						<button
							type="button"
							class="-mr-2.5 grid size-11 shrink-0 cursor-pointer place-items-center text-muted hover:text-ink"
							aria-label={m.books.removeMark(k.n)}
							onclick={() => {
								close();
								onremove(k.n);
							}}
							><svg
								aria-hidden="true"
								width="16"
								height="16"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.2"
								stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg
							></button
						>
					</li>
				{/each}
			</ol>
			<!-- Started mid-book, or a chapter forgotten: the number is theirs to correct -->
			{@render ask(
				m.books.inChapter,
				String(n),
				since ? m.books.since(since) : '',
				lowest,
				10_000,
				onnumber,
				close
			)}
		{/if}
		{#if pages}
			{@render ask(m.books.readerShows, String(percent), '%', 0, 100, onpercent, close)}
		{/if}
		<button
			type="button"
			class="mt-1.5 min-h-11 cursor-pointer self-start font-semibold text-accent-ink"
			onclick={() => {
				close();
				onfinish();
			}}>{m.books.finished}</button
		>
	{/snippet}
</Sheet>

{#snippet ask(
	label: string,
	value: string,
	after: string,
	min: number,
	max: number,
	onsave: (n: number) => void,
	close: () => void
)}
	{@const id = `ask-${max}`}
	{@const send = (el: HTMLInputElement) => {
		const v = number(el.value, min, max);
		if (v === null) return el.select();
		close();
		if (String(v) !== value) onsave(v);
	}}
	<div class="mt-2 flex items-center gap-2 border-t border-line pt-3">
		<label for={id} class="flex-1"
			>{label}{#if after && after !== '%'}<span class="block text-[13px] text-muted">{after}</span
				>{/if}</label
		>
		<input
			{id}
			type="text"
			inputmode="numeric"
			enterkeyhint="done"
			maxlength="5"
			{value}
			class={FIELD}
			onfocus={(e) => e.currentTarget.select()}
			onchange={(e) => e.stopPropagation()}
			onkeydown={(e) => {
				if (e.key !== 'Enter') return;
				e.preventDefault();
				send(e.currentTarget);
			}}
		/>
		{#if after === '%'}<span>%</span>{/if}
		<button
			type="button"
			class="btn-ghost px-3.5"
			onclick={(e) =>
				send(e.currentTarget.parentElement!.querySelector<HTMLInputElement>('input')!)}
			>{m.books.ok}</button
		>
	</div>
{/snippet}
