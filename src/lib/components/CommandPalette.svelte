<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { deserialize } from '$app/forms';
	import { resolve } from '$app/paths';
	import { flushSync } from 'svelte';
	import { statusName } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { askSeenWhen } from '#lib/seen-when.svelte.ts';
	import { askRating } from '#lib/rating.svelte.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';
	import type { MediaType } from '#lib/labels.ts';
	import type { EpisodeToRate } from '#lib/server/episodes.ts';

	/**
	 * Command palette (#135), Ctrl/Cmd+K: works in progress (+1, completed) without leaving the page,
	 * works of the catalogue, pages, and a full search.
	 */
	let { signedIn }: { signedIn: boolean } = $props();
	const m = $derived(i18n.m);

	type Entry = {
		id: number;
		mediaId: number;
		type: MediaType;
		title: string;
		posterUrl: string | null;
		progress: number;
		totalUnits: number | null;
		score: number | null;
	};
	type Work = {
		id: number;
		type: MediaType;
		title: string;
		posterUrl: string | null;
		year: number | null;
	};
	type Command = { key: string; group: string; label: string; hint?: string; run: () => unknown };

	let dialog: HTMLDialogElement | undefined = $state();
	let q = $state('');
	let active = $state(0);
	let entries = $state<Entry[]>([]);
	let works = $state<Work[]>([]);
	let busy = $state(false);
	let controller: AbortController | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

	const pages = $derived(
		[
			{ href: resolve('/(app)'), label: m.nav.home },
			{ href: resolve('search'), label: m.palette.searchPage },
			...(signedIn
				? [
						{ href: resolve('library'), label: m.nav.library },
						{ href: resolve('lists'), label: m.nav.lists },
						{ href: resolve('calendar'), label: m.nav.calendar },
						{ href: resolve('activity'), label: m.nav.activity },
						{ href: resolve('stats'), label: m.nav.stats },
						{ href: resolve('history'), label: m.nav.history },
						{ href: resolve('import'), label: m.nav.import },
						{ href: resolve('integrations'), label: m.nav.integrations },
						{ href: resolve('settings'), label: m.nav.settings }
					]
				: [])
		].filter((p) => !q.trim() || fold(p.label).includes(fold(q.trim())))
	);

	const commands = $derived<Command[]>([
		...entries.flatMap((e) => [
			...(e.type === 'movie'
				? []
				: [
						{
							key: `plus-${e.id}`,
							group: m.palette.actions,
							label: m.palette.plusOne(e.title),
							hint: `${e.progress} → ${e.progress + 1}${e.totalUnits ? ` / ${e.totalUnits}` : ''}`,
							run: () => act(e, 'increment', {})
						}
					]),
			{
				key: `done-${e.id}`,
				group: m.palette.actions,
				label: m.palette.complete(e.title, statusName(m, 'completed', e.type)),
				run: () => act(e, 'status', { status: 'completed' })
			}
		]),
		...works.map((w) => ({
			key: `work-${w.id}`,
			group: m.palette.works,
			label: w.title,
			hint: w.year ? String(w.year) : undefined,
			run: () => goto(resolve('/(app)/media/[id]', { id: String(w.id) }))
		})),
		...pages.map((p) => ({
			key: `page-${p.href}`,
			group: m.palette.pages,
			label: p.label,
			run: () => goto(p.href)
		})),
		...(q.trim().length >= 2
			? [
					{
						key: 'search',
						group: m.palette.pages,
						label: m.palette.searchFor(q.trim()),
						// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, with a query
						run: () => goto(`${resolve('search')}?${new URLSearchParams({ q: q.trim() })}`)
					}
				]
			: [])
	]);

	$effect(() => {
		if (active >= commands.length) active = Math.max(0, commands.length - 1);
	});

	/** Opens the palette; the field takes the focus in the same keystroke. */
	export function open() {
		if (dialog?.open) return;
		q = '';
		active = 0;
		flushSync();
		dialog?.showModal();
		load();
	}

	function load() {
		clearTimeout(timer);
		controller?.abort();
		const query = q.trim();
		// Until the answer: what no longer matches goes at once, so Enter never runs a stale command
		const match = (title: string) => fold(title).includes(fold(query));
		entries = entries.filter((e) => match(e.title));
		works = works.filter((w) => match(w.title));
		timer = setTimeout(
			async () => {
				const signal = (controller = new AbortController()).signal;
				try {
					const res = await fetch(`${resolve('palette')}?${new URLSearchParams({ q: query })}`, {
						signal
					});
					if (!res.ok) return;
					const data = (await res.json()) as { entries: Entry[]; works: Work[] };
					entries = data.entries;
					works = data.works;
					active = 0;
				} catch {
					// Aborted by the next keystroke, or offline: the pages still work
				}
			},
			query ? 120 : 0
		);
	}

	/** +1 or "completed" on a work in progress, through the home page's actions: the page stays. */
	async function act(e: Entry, action: 'increment' | 'status', fields: Record<string, string>) {
		const when =
			action === 'status'
				? await askSeenWhen(e.type, e.totalUnits ? e.totalUnits - e.progress : null)
				: {};
		if (!when) return;
		busy = true;
		try {
			const res = await postAction(`${resolve('/(app)')}?/${action}`, {
				entryId: e.id,
				...fields,
				...when
			});
			const result = deserialize(await res.text());
			if (result.type !== 'success') throw new Error(action);
			const change = result.data as
				{ completed?: boolean; score?: number | null; episode?: EpisodeToRate | null } | undefined;
			const target = { mediaId: e.mediaId, title: e.title, type: e.type, posterUrl: e.posterUrl };
			if (action === 'status') askRating(target, e.score);
			else if (change?.completed) askRating(target, change.score ?? null);
			else if (change?.episode) askRating({ ...target, episode: change.episode }, null);
			done();
			dialog?.close();
			await invalidateAll();
		} catch {
			toastError(m.palette.failed);
		}
		busy = false;
	}

	function run(c: Command | undefined) {
		if (!c || busy) return;
		if (!c.key.startsWith('plus-') && !c.key.startsWith('done-')) dialog?.close();
		c.run();
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const n = commands.length;
			if (n) active = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
			document.getElementById(`palette-${active}`)?.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter' && !e.isComposing) {
			e.preventDefault();
			run(commands[active]);
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			if (dialog?.open) dialog.close();
			else open();
		}
	}}
/>

<dialog
	bind:this={dialog}
	aria-label={m.palette.title}
	class="mx-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_32px_80px_-16px_rgb(0_0_0/0.6)] backdrop:bg-black/60"
	onclick={(e) => e.target === dialog && dialog.close()}
>
	<div class="flex items-center gap-3 border-b border-line px-4">
		<svg
			aria-hidden="true"
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			class="shrink-0 text-muted"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg
		>
		<input
			bind:value={q}
			type="text"
			role="combobox"
			aria-expanded="true"
			aria-controls="palette-list"
			aria-autocomplete="list"
			aria-activedescendant={commands.length ? `palette-${active}` : undefined}
			aria-label={m.palette.title}
			placeholder={m.palette.placeholder}
			autocomplete="off"
			spellcheck="false"
			class="min-w-0 flex-1 bg-transparent py-3.5 text-base text-ink outline-none placeholder:text-muted"
			oninput={load}
			{onkeydown}
		/>
		<kbd class="hidden rounded border border-line px-1.5 py-0.5 text-[11px] text-muted md:inline"
			>Esc</kbd
		>
	</div>
	<ul
		id="palette-list"
		role="listbox"
		aria-label={m.palette.title}
		aria-busy={busy}
		class="max-h-[min(26rem,60vh)] overflow-y-auto p-1.5"
	>
		{#each commands as c, i (c.key)}
			{#if i === 0 || commands[i - 1].group !== c.group}
				<li role="presentation" class="px-2.5 pt-2.5 pb-1 text-xs font-semibold text-muted">
					{c.group}
				</li>
			{/if}
			<li
				id="palette-{i}"
				role="option"
				aria-selected={i === active}
				class="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm {i === active
					? 'bg-surface-2'
					: ''}"
				onmousemove={() => (active = i)}
				onclick={() => run(c)}
				onkeydown={() => {}}
			>
				<span class="min-w-0 flex-1 truncate">{c.label}</span>
				{#if c.hint}<span class="shrink-0 text-xs text-muted tabular-nums">{c.hint}</span>{/if}
			</li>
		{:else}
			<li role="presentation" class="px-2.5 py-6 text-center text-sm text-muted">
				{m.palette.empty}
			</li>
		{/each}
	</ul>
</dialog>
