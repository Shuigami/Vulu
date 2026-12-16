<script lang="ts">
	// "My edition" (#168): the editions Open Library lists for a book, to pick the one read. Its
	// cover, title and page count become the reader's; the language of the interface comes first.
	import { sheetdrag } from '#lib/sheet.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { rescale } from '#lib/labels.ts';
	import type { BookEdition } from '#lib/server/providers/types.ts';

	const m = $derived(i18n.m);

	type Props = {
		mediaId: number;
		/** The edition chosen so far, null for the work. */
		current: string | null;
		/** By page: the progress and total, to say where the progress goes. Null by chapter. */
		pages: { progress: number; total: number | null; catalogue: number | null } | null;
		onchoose: (key: string | null) => void;
		onclose: () => void;
	};
	let { mediaId, current, pages, onchoose, onclose }: Props = $props();

	let dialog = $state<HTMLDialogElement>();
	let editions = $state<BookEdition[] | null>(null);
	let failed = $state(false);
	let query = $state('');
	// ISO 639-2 (Open Library) to the interface's two-letter codes, for names and the first filter
	const TWO: Record<string, string> = {
		eng: 'en',
		fre: 'fr',
		ger: 'de',
		spa: 'es',
		ita: 'it',
		por: 'pt',
		rus: 'ru',
		pol: 'pl',
		jpn: 'ja',
		chi: 'zh',
		cze: 'cs',
		dut: 'nl',
		swe: 'sv',
		nor: 'no',
		dan: 'da',
		fin: 'fi',
		hun: 'hu',
		tur: 'tr',
		ukr: 'uk',
		kor: 'ko',
		gre: 'el',
		ara: 'ar',
		heb: 'he',
		rum: 'ro',
		bul: 'bg',
		cat: 'ca',
		lit: 'lt',
		srp: 'sr',
		hrv: 'hr',
		slo: 'sk'
	};
	const names = $derived(new Intl.DisplayNames([intlLocale[i18n.locale]], { type: 'language' }));
	const languageName = (code: string) => {
		try {
			return names.of(TWO[code] ?? code) ?? code;
		} catch {
			return code;
		}
	};
	const mine = $derived(i18n.locale === 'fr' ? 'fre' : 'eng');
	// Languages present, most editions first; the reader's own first of all
	const languages = $derived.by(() => {
		const n: Record<string, number> = {};
		for (const e of editions ?? []) for (const l of e.languages) n[l] = (n[l] ?? 0) + 1;
		return Object.entries(n).sort(
			(a, b) => Number(b[0] === mine) - Number(a[0] === mine) || b[1] - a[1]
		);
	});
	let language = $state<string | null>(null);
	$effect(() => {
		// The reader's language when the book has editions in it, else all of them
		if (language === null && editions) language = languages.some(([l]) => l === mine) ? mine : '';
	});
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase().replace(/-/g, '');
		return (editions ?? []).filter(
			(e) =>
				(!language || e.languages.includes(language)) &&
				(!q ||
					[e.title, e.publisher, e.date, e.isbn, e.format]
						.filter(Boolean)
						.some((v) => String(v).toLowerCase().replace(/-/g, '').includes(q)))
		);
	});

	// Changing the page count moves the progress: said before it happens
	// The key of the edition asked about ('' for the work)
	let asking = $state<string | null>(null);
	const newTotal = (e: BookEdition | null) =>
		e ? (e.pages ?? pages?.total ?? null) : (pages?.catalogue ?? null);
	const moves = (e: BookEdition | null) => {
		if (!pages || !pages.progress) return null;
		const to = newTotal(e);
		if (!to || !pages.total || to === pages.total) return null;
		return { from: pages.progress, to: rescale(pages.progress, pages.total, to) };
	};
	function choose(e: BookEdition | null) {
		const key = e?.key ?? '';
		if (moves(e) && asking !== key) {
			asking = key;
			return;
		}
		dialog?.close();
		onchoose(e?.key ?? null);
	}

	$effect(() => {
		if (dialog?.open) return;
		dialog?.showModal();
		// showModal focuses the first button ("Any edition"), which then wears a focus ring
		(document.activeElement as HTMLElement | null)?.blur();
		fetch(`/media/${mediaId}/editions`)
			.then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
			.then((body: { editions: BookEdition[] }) => (editions = body.editions))
			.catch(() => (failed = true));
	});
	const line = (e: BookEdition) =>
		[
			e.publisher,
			e.year ?? e.date,
			e.languages.map(languageName).join(', ') || null,
			e.pages ? m.books.pages(e.pages) : null,
			e.format
		]
			.filter(Boolean)
			.join(' · ');
</script>

<!-- A sheet from the bottom on phones, a centred dialog on wider screens (like ProgressSheet) -->
<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby="edition-sheet-title"
	{onclose}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:h-[85dvh] max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:max-h-[80vh] md:w-[34rem] md:rounded-2xl md:border"
>
	<div class="flex h-full max-h-[inherit] flex-col gap-3 p-4 pb-0 sm:p-5 sm:pb-0">
		<!-- The fixed top drags the sheet down (the list scrolls, see data-sheet-scroll) -->
		<div class="flex shrink-0 touch-pan-x flex-col gap-3">
			<span
				aria-hidden="true"
				class="h-1.5 w-10 shrink-0 self-center rounded-full bg-line md:hidden"
			></span>
			<h2 id="edition-sheet-title" class="shrink-0 h2">{m.books.editionsTitle}</h2>
			{#if editions?.length}
				<input
					type="search"
					bind:value={query}
					placeholder={m.books.editionsFilter}
					aria-label={m.books.editionsFilter}
					class="field shrink-0"
				/>
				{#if languages.length > 1}
					<div
						role="radiogroup"
						aria-label={m.books.language}
						class="scroll-row shrink-0 touch-pan-x"
						data-no-haptic
					>
						<button
							type="button"
							role="radio"
							aria-checked={language === ''}
							class={language === '' ? 'chip-on' : 'chip'}
							onclick={() => (language = '')}>{m.books.allLanguages}</button
						>
						{#each languages as [code, n] (code)}
							<button
								type="button"
								role="radio"
								aria-checked={language === code}
								class={language === code ? 'chip-on' : 'chip'}
								onclick={() => (language = code)}>{languageName(code)} · {n}</button
							>
						{/each}
					</div>
				{/if}
			{/if}
		</div>

		<!-- The list runs to the bottom edge: the home bar's (or the keyboard's) room is inside it -->
		<ul
			class="-mx-2 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))]"
			data-no-swipe
			data-sheet-scroll
			data-no-haptic
		>
			<li>
				<button
					type="button"
					class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 text-left outline-offset-[-2px] hover:bg-line/40"
					aria-current={current === null ? 'true' : undefined}
					onclick={() => choose(null)}
				>
					<span class="grid h-14 w-10 shrink-0 place-items-center rounded-sm bg-line/60 text-muted"
						>⁂</span
					>
					<span class="flex min-w-0 flex-col">
						<span class="font-semibold">{m.books.anyEdition}</span>
						<span class="text-[13px] text-muted">{m.books.anyEditionHelp}</span>
					</span>
					{#if current === null}<span class="ml-auto text-accent-ink" aria-hidden="true">✓</span
						>{/if}
				</button>
				{#if asking === '' && moves(null)}
					{@const mv = moves(null)!}
					<p class="mx-2 mb-2 flex flex-wrap items-center gap-2 text-[13px]" role="alert">
						{m.books.progressMoves(mv.from, mv.to)}
						<button
							type="button"
							class="btn-accent min-h-8 text-[13px]"
							onclick={() => choose(null)}>{m.books.confirm}</button
						>
					</p>
				{/if}
			</li>
			{#if failed}
				<li class="px-2 py-4 text-sm text-muted">{m.books.editionsFailed}</li>
			{:else if editions === null}
				<li class="px-2 py-4 text-sm text-muted" aria-busy="true">{m.books.loading}</li>
			{:else if !editions.length}
				<li class="px-2 py-4 text-sm text-muted">{m.books.noEditions}</li>
			{/if}
			{#each shown as e (e.key)}
				<li>
					<button
						type="button"
						class="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 text-left outline-offset-[-2px] hover:bg-line/40"
						aria-current={current === e.key ? 'true' : undefined}
						onclick={() => choose(e)}
					>
						{#if e.cover}
							<img
								src={e.cover.replace('-L.jpg', '-S.jpg')}
								alt=""
								loading="lazy"
								class="h-14 w-10 shrink-0 rounded-sm bg-line object-cover"
							/>
						{:else}
							<span class="h-14 w-10 shrink-0 rounded-sm bg-line/60"></span>
						{/if}
						<span class="flex min-w-0 flex-col">
							<span class="line-clamp-2 font-semibold">{e.title}</span>
							<span class="text-[13px] text-muted">{line(e)}</span>
						</span>
						{#if current === e.key}<span class="ml-auto text-accent-ink" aria-hidden="true">✓</span
							>{/if}
					</button>
					{#if asking === e.key}
						{@const mv = moves(e)!}
						<p class="mx-2 mb-2 flex flex-wrap items-center gap-2 text-[13px]" role="alert">
							{m.books.progressMoves(mv.from, mv.to)}
							<button type="button" class="btn-accent min-h-8 text-[13px]" onclick={() => choose(e)}
								>{m.books.confirm}</button
							>
						</p>
					{/if}
				</li>
			{/each}
		</ul>
	</div>
</dialog>
