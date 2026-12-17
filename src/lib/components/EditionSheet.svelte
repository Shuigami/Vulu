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
		/** The edition chosen so far (shown at the top), null for the work. */
		current: BookEdition | null;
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
	// The reader's own language first, then the others by number of editions; '' (unknown) last
	const groupOf = (e: BookEdition) => (e.languages.includes(mine) ? mine : (e.languages[0] ?? ''));
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase().replace(/-/g, '');
		const groups: Record<string, BookEdition[]> = {};
		for (const e of editions ?? []) {
			if (e.key === current?.key) continue;
			if (
				q &&
				![e.title, e.publisher, e.date, e.isbn, e.format]
					.filter(Boolean)
					.some((v) => String(v).toLowerCase().replace(/-/g, '').includes(q))
			)
				continue;
			const g = groupOf(e);
			(groups[g] ??= []).push(e);
		}
		const rank = (code: string) => (code === mine ? 0 : code === '' ? 2 : 1);
		return Object.entries(groups).sort(
			(a, b) => rank(a[0]) - rank(b[0]) || b[1].length - a[1].length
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
		// showModal focuses the first button, which then wears a focus ring
		(document.activeElement as HTMLElement | null)?.blur();
		fetch(`/media/${mediaId}/editions`)
			.then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
			.then((body: { editions: BookEdition[] }) => (editions = body.editions))
			.catch(() => (failed = true));
	});
	// Publisher and year name an edition; its title only when it has neither
	const name = (e: BookEdition) =>
		[e.publisher, e.year ?? e.date].filter(Boolean).join(', ') || e.title;
	// Chapters stand out: they are rare (a table of contents) and spare the reader counting them
	const facts = (e: BookEdition) =>
		[
			e.pages && { text: m.books.pages(e.pages), chapters: false },
			e.chapters && { text: m.books.chapters(e.chapters), chapters: true },
			e.format && { text: e.format, chapters: false }
		].filter((f) => !!f);
</script>

{#snippet cover(e: BookEdition | null, big: boolean)}
	{#if e?.cover}
		<img
			src={e.cover.replace('-L.jpg', big ? '-M.jpg' : '-S.jpg')}
			alt=""
			loading="lazy"
			class="{big ? 'h-24 w-16' : 'h-15 w-10'} shrink-0 rounded-sm bg-line object-cover"
		/>
	{:else}
		<span
			class="{big
				? 'h-24 w-16'
				: 'h-15 w-10'} grid shrink-0 place-items-center rounded-sm bg-line/60 text-muted"
			>{e ? '' : '⁂'}</span
		>
	{/if}
{/snippet}

{#snippet moving(e: BookEdition | null)}
	{@const mv = moves(e)}
	{#if mv && asking === (e?.key ?? '')}
		<p class="mt-2 flex flex-wrap items-center gap-2 text-[13px]" role="alert">
			{m.books.progressMoves(mv.from, mv.to)}
			<button type="button" class="btn-accent min-h-8 text-[13px]" onclick={() => choose(e)}
				>{m.books.confirm}</button
			>
		</p>
	{/if}
{/snippet}

<!-- A sheet from the bottom on phones, a centred dialog on wider screens (like ProgressSheet) -->
<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby="edition-sheet-title"
	{onclose}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="overflow-hidden border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:h-[85dvh] max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:max-h-[80vh] md:w-[34rem] md:rounded-2xl md:border"
>
	<div class="flex h-full max-h-[inherit] flex-col gap-3 p-4 pb-0 sm:p-5 sm:pb-0">
		<!-- The fixed top drags the sheet down (the list scrolls, see data-sheet-scroll) -->
		<div class="flex shrink-0 flex-col gap-3">
			<span
				aria-hidden="true"
				class="h-1.5 w-10 shrink-0 self-center rounded-full bg-line md:hidden"
			></span>
			<h2 id="edition-sheet-title" class="shrink-0 h2">{m.books.editionsTitle}</h2>

			<!-- The edition read so far, or the work when none is chosen -->
			<div class="rounded-2xl border border-accent/40 bg-accent/10 p-3.5">
				<div class="flex gap-3.5">
					{@render cover(current, true)}
					<div class="flex min-w-0 flex-col items-start gap-1.5">
						<span class="text-[11px] font-bold tracking-widest text-accent-ink uppercase"
							>{m.books.yourEdition}</span
						>
						{#if current}
							<span class="line-clamp-2 font-semibold">{name(current)}</span>
							{#if facts(current).length}
								<span class="flex flex-wrap gap-1.5">
									{#each facts(current) as f (f.text)}
										<span class="rounded-md bg-surface px-2 py-0.5 text-xs">{f.text}</span>
									{/each}
								</span>
							{/if}
							<button
								type="button"
								class="min-h-7 cursor-pointer text-[13px] text-muted underline underline-offset-3 hover:text-ink"
								onclick={() => choose(null)}>{m.books.noEdition}</button
							>
						{:else}
							<span class="font-semibold">{m.books.anyEdition}</span>
							<span class="text-[13px] text-muted">{m.books.anyEditionHelp}</span>
						{/if}
					</div>
				</div>
				{@render moving(null)}
			</div>

			{#if editions?.length}
				<input
					type="search"
					bind:value={query}
					placeholder={m.books.editionsFilter(editions.length)}
					aria-label={m.books.editionsFilter(editions.length)}
					class="field shrink-0"
				/>
			{/if}
		</div>

		<!-- The list runs to the bottom edge: the home bar's (or the keyboard's) room is inside it -->
		<div
			class="-mr-4 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pr-4 pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))] sm:-mr-5 sm:pr-5"
			data-no-swipe
			data-sheet-scroll
			data-no-haptic
		>
			{#if failed}
				<p class="py-4 text-sm text-muted">{m.books.editionsFailed}</p>
			{:else if editions === null}
				<p class="py-4 text-sm text-muted" aria-busy="true">{m.books.loading}</p>
			{:else if !editions.length}
				<p class="py-4 text-sm text-muted">{m.books.noEditions}</p>
			{/if}
			{#each shown as [code, list] (code)}
				<section aria-labelledby="edition-lang-{code || 'unknown'}">
					<div class="flex items-baseline justify-between pt-3.5 pb-1.5">
						<h3 id="edition-lang-{code || 'unknown'}" class="eyebrow">
							{code ? languageName(code) : m.books.unknownLanguage}
						</h3>
						<span class="text-xs text-muted">{m.books.editionCount(list.length)}</span>
					</div>
					<ul>
						{#each list as e (e.key)}
							<li class="border-t border-line">
								<button
									type="button"
									class="flex w-full cursor-pointer items-center gap-3 py-2.5 text-left outline-offset-[-2px] hover:bg-line/30"
									onclick={() => choose(e)}
								>
									{@render cover(e, false)}
									<span class="flex min-w-0 flex-1 flex-col gap-1">
										<span class="line-clamp-2 font-semibold">{name(e)}</span>
										{#if facts(e).length}
											<span class="text-xs text-muted">
												{#each facts(e) as f, i (f.text)}
													{#if i}<span> · </span>{/if}<span class={f.chapters ? 'text-book' : ''}
														>{f.text}</span
													>
												{/each}
											</span>
										{/if}
									</span>
									<svg
										class="shrink-0 text-muted"
										width="16"
										height="16"
										viewBox="0 0 16 16"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg
									>
								</button>
								{@render moving(e)}
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</div>
	</div>
</dialog>
