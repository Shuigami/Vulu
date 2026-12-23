<script lang="ts">
	import { sheetdrag } from '#lib/sheet.ts';
	// "Page reached" (#138): jump to a page, chapter or episode in one go from a card, instead of
	// tapping +1 again and again. A long press on +1 (right click, context menu key) or a tap on
	// the figure opens it.
	import type { BookUnit, MediaType } from '#lib/labels.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	type Props = {
		title: string;
		type: MediaType;
		progress: number;
		/** Units of the work (the edition's for books), null when unknown. */
		total: number | null;
		/** Asked before "Finished" when it fills the progress (`m.home.completeJump`). */
		confirmComplete: string | null;
		/**
		 * Books: the page or the chapter, whichever the reader has in mind when closing the book.
		 * `names`: the chapters' titles, when known.
		 */
		book?: {
			page: number;
			chapter: number;
			pages: number | null;
			chapters: number | null;
			names?: string[];
		} | null;
		onsave: (progress: number, unit?: BookUnit) => void;
		oncomplete: () => void;
		onclose: () => void;
	};
	let {
		title,
		type: ownType,
		progress: ownProgress,
		total: ownTotal,
		confirmComplete,
		book = null,
		onsave,
		oncomplete,
		onclose
	}: Props = $props();

	// What the field counts: the entry's unit at first; a chapter counts like a manga's
	let picked = $state<BookUnit | null>(null);
	const unit = $derived(
		book ? (picked ?? (ownType === 'manga' ? ('chapters' as const) : ('pages' as const))) : null
	);
	const type = $derived<MediaType>(
		unit === 'chapters' ? 'manga' : unit === 'pages' ? 'book' : ownType
	);
	const progress = $derived(
		book && picked ? (unit === 'chapters' ? book.chapter : book.page) : ownProgress
	);
	const total = $derived(
		book && picked ? (unit === 'chapters' ? book.chapters : book.pages) : ownTotal
	);
	/** A chapter past the known count is allowed: the reader's edition has more. */
	const open = $derived(unit === 'chapters');

	let dialog = $state<HTMLDialogElement>();
	let input = $state<HTMLInputElement>();
	// Kindle and Kobo show a percentage, not a page: typed in %, saved as the page it stands for
	let percent = $state(false);
	let value = $state<number | null>(null);
	let confirming = $state(false);

	const read = $derived(type === 'manga' || type === 'book');
	/** Bigger steps for pages than for chapters or episodes. */
	const steps = $derived(type === 'book' ? [10, 25, 50] : [1, 5, 10]);
	const cap = (n: number) => Math.max(0, Math.round(total && !open ? Math.min(total, n) : n));
	/** The unit the field stands for, from what is typed. */
	const target = $derived(
		value == null || Number.isNaN(value)
			? null
			: percent && total
				? cap((value / 100) * total)
				: cap(value)
	);

	/** Focused and selected, so typing replaces the current value. */
	const focusField = () => {
		input?.focus();
		input?.select();
	};
	$effect(() => {
		if (dialog?.open) return;
		value = progress;
		dialog?.showModal();
		// iOS opens the keyboard only for a focus made during a gesture: the opener mounts this
		// sheet synchronously (flushSync) in its tap. A long press opens it with the finger still
		// down, outside any gesture: the keyboard comes when the finger lifts.
		focusField();
		window.addEventListener('touchend', focusField, { once: true, capture: true });
		return () => window.removeEventListener('touchend', focusField, { capture: true });
	});

	function setMode(next: boolean, to: BookUnit | null = null) {
		if (next === percent && (!book || to === unit)) return;
		// Between a number and its percentage, what was typed is kept
		const typed = !book || to === unit ? target : null;
		if (book) picked = to;
		percent = next;
		const at = typed ?? progress;
		value = next && total ? Math.round((at / total) * 100) : at;
		input?.select();
	}
	function save(n: number | null) {
		if (n == null) return;
		dialog?.close();
		if (n !== progress) onsave(n, unit ?? undefined);
	}
	function finish() {
		if (confirmComplete && !confirming) {
			confirming = true;
			return;
		}
		dialog?.close();
		oncomplete();
	}
</script>

<!-- A sheet from the bottom on phones, a centred dialog on wider screens (like CompletionDate) -->
<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby="progress-sheet-title"
	{onclose}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[26rem] md:rounded-2xl md:border"
>
	<form
		class="flex flex-col gap-4 p-4 pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))] sm:p-5"
		onsubmit={(e) => {
			e.preventDefault();
			save(target);
		}}
	>
		<span aria-hidden="true" class="h-1.5 w-10 self-center rounded-full bg-line md:hidden"></span>
		<div class="flex items-start justify-between gap-3">
			<div class="flex min-w-0 flex-col gap-1">
				<h2 id="progress-sheet-title" class="h2">{m.progressSheet.title(type)}</h2>
				<p class="truncate text-sm text-muted">{title}</p>
			</div>
			{#if book}
				<!-- A percentage stands for a page, so it needs the book's count -->
				<div role="radiogroup" aria-label={m.progressSheet.mode} class="flex shrink-0 gap-1">
					{#each ['pages', 'chapters'] as const as u (u)}
						{@const on = !percent && unit === u}
						<button
							type="button"
							role="radio"
							aria-checked={on}
							class={on ? 'chip-on' : 'chip'}
							onclick={() => setMode(false, u)}
							>{m.progressSheet.unit(u === 'pages' ? 'book' : 'manga')}</button
						>
					{/each}
					{#if book.pages}
						<button
							type="button"
							role="radio"
							aria-checked={percent}
							class={percent ? 'chip-on' : 'chip'}
							onclick={() => setMode(true, 'pages')}>%</button
						>
					{/if}
				</div>
			{:else if total}
				<div role="radiogroup" aria-label={m.progressSheet.mode} class="flex shrink-0 gap-1">
					<button
						type="button"
						role="radio"
						aria-checked={!percent}
						class={percent ? 'chip' : 'chip-on'}
						onclick={() => setMode(false)}>{m.progressSheet.unit(type)}</button
					>
					<button
						type="button"
						role="radio"
						aria-checked={percent}
						class={percent ? 'chip-on' : 'chip'}
						onclick={() => setMode(true)}>%</button
					>
				</div>
			{/if}
		</div>

		<!-- The size on the label: phones keep fields at least 1em of their parent (layout.css) -->
		<label class="flex items-baseline gap-2 font-display text-3xl font-extrabold">
			<span class="sr-only">{m.progressSheet.title(type)}</span>
			<input
				bind:this={input}
				bind:value
				type="number"
				inputmode="numeric"
				enterkeyhint="done"
				min="0"
				max={percent ? 100 : open ? undefined : (total ?? undefined)}
				class="field w-32 tabular-nums"
			/>
			<span class="font-sans text-base font-medium text-muted tabular-nums">
				{#if percent}
					% · {m.progressSheet.equals(type, target ?? 0)}
				{:else if total}
					/ {total}
				{/if}
			</span>
		</label>

		{#if unit === 'chapters' && target && book?.names?.[target - 1]}
			<p class="-mt-2 truncate text-sm text-muted">{book.names[target - 1]}</p>
		{/if}

		<div class="flex flex-wrap gap-2">
			{#each steps as step (step)}
				<button
					type="button"
					class="btn-ghost min-w-16 tabular-nums"
					aria-label={m.progressSheet.add(type, step)}
					onclick={() => save(cap(progress + step))}>+{step}</button
				>
			{/each}
		</div>

		{#if confirming && confirmComplete}
			<p role="alert" class="text-sm text-muted">{confirmComplete}</p>
		{/if}
		<div class="grid grid-cols-2 gap-2">
			<button type="button" class="btn-ghost" onclick={finish}
				>{confirming ? m.progressSheet.confirmFinished : m.progressSheet.finished(read)}</button
			>
			<button class="btn-accent" disabled={target == null}>{m.common.save}</button>
		</div>
	</form>
</dialog>
