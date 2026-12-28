<script lang="ts">
	// "My copy": what the reader sets once per book. The edition, the cover, where the chapters come
	// from, the count and the unit; each row opens (or is) its own control.
	import { rescale, type BookUnit } from '#lib/labels.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import Sheet from './Sheet.svelte';

	const m = $derived(i18n.m);

	type Props = {
		edition: string | null;
		/** Whose cover is shown. */
		cover: 'mine' | 'edition' | 'work';
		/** The chapters known, and whether they come from the reader's EPUB. */
		chapters: number | null;
		epub: boolean;
		unit: BookUnit;
		progress: number;
		/** The other marker (a chapter beside the page), 0 when never given. */
		other: number;
		total: number | null;
		/** The copy's pages. */
		pages: number | null;
		/** The chapter count others gave. */
		hint: { chapters: number; from: 'members' | 'edition' } | null;
		busy: boolean;
		onedition: () => void;
		oncover: (e: Event & { currentTarget: HTMLInputElement }) => void;
		onremovecover: () => void;
		onepub: (e: Event & { currentTarget: HTMLInputElement }) => void;
		onremoveepub: () => void;
		ontotal: (n: number) => void;
		onunit: (unit: BookUnit, chapters: number) => void;
		onclose: () => void;
	};
	let {
		edition,
		cover,
		chapters,
		epub,
		unit,
		progress,
		other,
		total,
		pages,
		hint,
		busy,
		onedition,
		oncover,
		onremovecover,
		onepub,
		onremoveepub,
		ontotal,
		onunit,
		onclose
	}: Props = $props();

	const byChapter = $derived(unit === 'chapters');
	const to = $derived<BookUnit>(byChapter ? 'pages' : 'chapters');
	// Changing the unit is asked first: the progress moves with it
	let asking = $state(false);
	// The suggestion when the sheet opens
	// svelte-ignore state_referenced_locally
	let typed = $state<number | null>(chapters ? null : (hint?.chapters ?? null));
	/** The progress once switched: the marker last given in that unit, else pro rata. */
	const becomes = $derived(
		other || rescale(progress, total, byChapter ? pages : typed || chapters || null)
	);
	const ROW =
		'flex min-h-12 w-full cursor-pointer items-center gap-2 border-t border-line text-left';
	const LINK = 'min-h-11 cursor-pointer text-[13px] text-muted hover:text-ink';
</script>

{#snippet value(text: string)}
	<span class="ml-auto flex min-w-0 items-center gap-1 pl-3 text-muted"
		><span class="truncate">{text}</span><svg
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
	>
{/snippet}

<Sheet title={m.books.copy} {onclose}>
	{#snippet children(close)}
		<button
			type="button"
			class={ROW}
			onclick={() => {
				close();
				onedition();
			}}
			><span class="shrink-0">{m.books.copyEdition}</span>{@render value(
				edition ?? m.books.anyCopy
			)}</button
		>
		<label class={ROW}
			><span class="shrink-0">{m.books.copyCover}</span>{@render value(
				cover === 'mine'
					? m.books.coverMine
					: cover === 'edition'
						? m.books.coverEdition
						: m.books.coverWork
			)}<span class="sr-only">{cover === 'mine' ? m.books.changePhoto : m.books.addPhoto}</span
			><input
				type="file"
				accept="image/*"
				class="sr-only"
				disabled={busy}
				onchange={oncover}
			/></label
		>
		{#if cover === 'mine'}
			<button type="button" class="{LINK} -mt-3 self-start" disabled={busy} onclick={onremovecover}
				>{m.books.removePhoto}</button
			>
		{/if}
		<!-- An e-reader's file gives the chapters' names and places; it stays on the device -->
		<label class={ROW}
			><span class="shrink-0">{m.books.copyChapters}</span>{@render value(
				!chapters
					? m.books.fromEpub
					: epub
						? m.books.chaptersEpub(chapters)
						: m.books.chaptersOnline(chapters)
			)}<span class="sr-only">{epub ? m.books.changeEpub : m.books.addEpub}</span><input
				type="file"
				accept=".epub,application/epub+zip"
				class="sr-only"
				disabled={busy}
				onchange={onepub}
			/></label
		>
		{#if epub}
			<button type="button" class="{LINK} -mt-3 self-start" disabled={busy} onclick={onremoveepub}
				>{m.books.removeEpub}</button
			>
		{/if}
		<label class="flex min-h-14 items-center gap-2 border-t border-line"
			><span class="flex-1">{m.books.copyTotal(unit)}</span>
			<input
				type="text"
				inputmode="numeric"
				enterkeyhint="done"
				maxlength="6"
				value={total ?? ''}
				placeholder="?"
				class="field w-20 px-1 text-center font-semibold tabular-nums"
				onfocus={(e) => e.currentTarget.select()}
				onkeydown={(e) => {
					if (e.key === 'Enter') e.currentTarget.blur();
				}}
				onchange={(e) => {
					e.stopPropagation();
					const n = Number(e.currentTarget.value);
					if (Number.isInteger(n) && n > 0) ontotal(n);
					else e.currentTarget.value = String(total ?? '');
				}}
			/></label
		>
		{#if byChapter && !total && hint}
			<button
				type="button"
				class="mb-3 chip min-h-9 self-start text-xs"
				onclick={() => ontotal(hint.chapters)}>{m.books.suggested(hint.chapters, hint.from)}</button
			>
		{/if}
		<button type="button" class={ROW} aria-expanded={asking} onclick={() => (asking = !asking)}
			><span class="shrink-0">{m.books.copyUnit}</span>{@render value(
				m.books.unitName(unit)
			)}</button
		>
		{#if asking}
			<div class="flex flex-col gap-2 rounded-xl bg-bg p-3 text-sm">
				{#if !byChapter && !chapters}
					<label class="flex flex-wrap items-center gap-2">
						{m.books.chaptersField}
						<input
							type="number"
							min="1"
							max="10000"
							inputmode="numeric"
							bind:value={typed}
							class="field w-20 px-2"
						/>
					</label>
					<span class="text-muted">{m.books.chaptersHelp}</span>
				{/if}
				{#if progress > 0}
					<span>{becomes ? m.books.becomes(to, becomes) : m.books.restarts}</span>
				{/if}
				<div class="flex gap-2">
					<button
						type="button"
						class="btn-accent text-sm"
						disabled={busy}
						onclick={() => {
							close();
							onunit(to, byChapter ? 0 : (typed ?? 0));
						}}>{byChapter ? m.books.byPage : m.books.byChapter}</button
					>
					<button type="button" class="btn-ghost text-sm" onclick={() => (asking = false)}
						>{m.common.cancel}</button
					>
				</div>
			</div>
		{/if}
	{/snippet}
</Sheet>
