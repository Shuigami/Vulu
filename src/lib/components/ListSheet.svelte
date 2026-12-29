<script lang="ts">
	// "Add to a list" from the long press menu: the member's lists, last used first, each a switch;
	// a new one is created with the work in it. Drawn by WorkMenu.svelte.
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Sheet from './Sheet.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { done, toastError } from '#lib/toast.svelte.ts';
	import { fetchLists, forgetLists, type MenuWork } from '#lib/work-menu.svelte.ts';

	let { work, onclose }: { work: MenuWork; onclose: () => void } = $props();
	const m = $derived(i18n.m);

	type Item = { id: number; name: string; has: boolean };
	// Kept in the order they opened in: a list just used must not jump under the finger
	let lists = $state<Item[] | null>(null);
	let mediaId = $state<number | null>(null);
	let name = $state('');
	let saving = $state(false);
	let changed = false;
	// Opened at its full height: it waits for the lists, unless they are slow
	let ready = $state(false);
	const PATIENCE = 500;

	onMount(async () => {
		mediaId = work.mediaId;
		const slow = setTimeout(() => (ready = true), PATIENCE);
		try {
			const res = await fetchLists(work);
			if (!res.ok) throw new Error('lists');
			({ mediaId, lists } = await res.json());
		} catch {
			toastError(m.home.statusFailed);
			lists = [];
		}
		clearTimeout(slow);
		ready = true;
	});

	async function post(change: { listId: number; on: boolean } | { name: string }) {
		saving = true;
		forgetLists();
		try {
			const res = await fetch(resolve('entry/lists'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					...(mediaId !== null
						? { mediaId }
						: { type: work.type, provider: work.provider, externalId: work.externalId }),
					...change
				})
			});
			if (!res.ok) throw new Error('lists');
			const saved = (await res.json()) as { mediaId: number; lists: Item[] };
			mediaId = saved.mediaId;
			const known = lists ?? [];
			lists = [
				...saved.lists.filter((l) => !known.some((k) => k.id === l.id)),
				...known.map((k) => saved.lists.find((l) => l.id === k.id) ?? k)
			];
			changed = true;
			done();
			return true;
		} catch {
			toastError(m.home.statusFailed);
			return false;
		} finally {
			saving = false;
		}
	}
	async function create(e: SubmitEvent) {
		e.preventDefault();
		if (name.trim() && (await post({ name: name.trim() }))) name = '';
	}
</script>

{#if ready}
	<Sheet
		title={m.entryMenu.lists}
		veil={false}
		onclose={() => {
			onclose();
			// Only these pages show lists: reloading the others would redraw them for nothing
			if (changed && /^\/\(app\)\/(lists|media|u)\b/.test(page.route.id ?? ''))
				void invalidateAll();
		}}
	>
		<p class="truncate text-sm text-muted">{work.title}</p>
		{#if lists === null}
			<p class="min-h-36 py-4 text-sm text-muted" aria-live="polite">{m.entryMenu.listsLoading}</p>
		{:else}
			{#if lists.length}
				<ul
					class="mt-3 max-h-[45vh] overflow-y-auto overscroll-contain"
					data-sheet-scroll
					data-no-haptic
				>
					{#each lists as l (l.id)}
						<li>
							<label
								class="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2 text-[15px] font-semibold hover:bg-surface-2"
							>
								<input
									type="checkbox"
									class="size-5 shrink-0 accent-accent"
									checked={l.has}
									disabled={saving}
									onchange={async (e) => {
										const box = e.currentTarget;
										if (!(await post({ listId: l.id, on: box.checked }))) box.checked = l.has;
									}}
								/><span class="min-w-0 truncate">{l.name}</span>
							</label>
						</li>
					{/each}
				</ul>
			{/if}
			<form class="mt-3 flex gap-2" onsubmit={create}>
				<input
					bind:value={name}
					maxlength="80"
					placeholder={m.entryMenu.newList}
					aria-label={m.entryMenu.newList}
					class="h-11 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 text-base text-ink outline-none placeholder:text-muted focus:border-accent sm:text-sm"
				/>
				<button class="btn-accent" disabled={saving || !name.trim()}
					>{m.entryMenu.createList}</button
				>
			</form>
		{/if}
	</Sheet>
{/if}
