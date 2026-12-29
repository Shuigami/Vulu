<script lang="ts">
	// The long press menu on any work (#151), opened by `use:workmenu` (work-menu.svelte.ts)
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import EntryMenu from './EntryMenu.svelte';
	import ListSheet from './ListSheet.svelte';
	import type { EntryStatus } from '#lib/labels.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { askRating } from '#lib/rating.svelte.ts';
	import { askSeenWhen } from '#lib/seen-when.svelte.ts';
	import { enqueue, isOffline } from '#lib/offline.svelte.ts';
	import { done, toastError } from '#lib/toast.svelte.ts';
	import {
		dismissedHere,
		forgetEntries,
		showLists,
		workMenu,
		type OpenMenu
	} from '#lib/work-menu.svelte.ts';
	import type { EntryChange } from '#lib/server/library.ts';

	let { signedIn }: { signedIn: boolean } = $props();
	$effect.pre(() => {
		workMenu.signedIn = signedIn;
	});

	const m = $derived(i18n.m);
	const open = $derived(workMenu.open);

	const href = (o: OpenMenu) =>
		o.work.mediaId === null
			? undefined
			: resolve('/(app)/media/[id]', { id: String(o.work.mediaId) });
	const signIn = $derived(
		`${resolve('login')}?redirectTo=${encodeURIComponent(page.url.pathname + page.url.search)}`
	);
	// "Terminé" fills the progress: asked first when that counts many units as seen
	const completeJump = (o: OpenMenu) => {
		const e = o.entry;
		if (!e || e.type === 'movie' || !e.totalUnits || e.progress >= e.totalUnits) return null;
		// Several episodes: the sheet asking when they were seen confirms it
		if ((e.type === 'tv' || e.type === 'anime') && e.totalUnits - e.progress > 1) return null;
		return m.home.completeJump(e.type, e.progress + 1, e.totalUnits);
	};

	/** The work named the way the endpoint takes it: its id, or the provider result to import. */
	const target = (o: OpenMenu) =>
		o.work.mediaId !== null
			? { mediaId: o.work.mediaId }
			: { type: o.work.type, provider: o.work.provider, externalId: o.work.externalId };

	async function post(body: Record<string, unknown>) {
		const res = await fetch(resolve('entry'), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		if (!res.ok) throw new Error(`entry: ${res.status}`);
		forgetEntries();
		return res.json();
	}

	async function select(o: OpenMenu, status: EntryStatus) {
		// Offline (#133): queued like on "Reprendre" when the entry exists; adding needs the server
		if (isOffline()) {
			if (!o.entry) return toastError(m.home.statusFailed);
			enqueue({ entryId: o.entry.id, kind: 'status', status });
			return done();
		}
		const e = o.entry;
		const when =
			status === 'completed'
				? await askSeenWhen(o.work.type, e?.totalUnits ? e.totalUnits - e.progress : null)
				: {};
		if (!when) return;
		try {
			const change = (await post({
				...target(o),
				status,
				before: 'before' in when
			})) as EntryChange;
			if (change.completed)
				askRating(
					{
						mediaId: change.mediaId,
						title: o.work.title,
						type: o.work.type,
						posterUrl: o.work.posterUrl
					},
					change.score
				);
			done();
			if (o.onchange) o.onchange({ mediaId: change.mediaId, status });
			else await invalidateAll();
		} catch {
			toastError(m.home.statusFailed);
		}
	}

	async function mute(o: OpenMenu) {
		try {
			await post({ ...target(o), mute: !o.entry?.notInterested });
			done();
			await invalidateAll();
		} catch {
			toastError(m.home.statusFailed);
		}
	}

	// "Not for me" (#176): a work not in the library leaves the suggestions, or comes back
	async function dismiss(o: OpenMenu) {
		const on = !o.dismissed;
		const key = o.work.provider ? `${o.work.provider}:${o.work.externalId}` : null;
		try {
			await post({ ...target(o), dismiss: on });
			if (key) {
				if (on) dismissedHere.add(key);
				else dismissedHere.delete(key);
			}
			done();
			await invalidateAll();
		} catch {
			toastError(m.home.statusFailed);
		}
	}

	function close() {
		const was = workMenu.open;
		workMenu.open = null;
		// Keyboard and mouse: back to the card (a finger does not need the focus ring)
		if (was && was.via !== 'touch' && was.returnTo?.isConnected)
			was.returnTo.focus({ preventScroll: true });
	}
</script>

{#if open}
	{@const o = open}
	{#key o}
		<EntryMenu
			title={o.work.title}
			status={o.entry?.status ?? null}
			type={o.work.type}
			anchor={o.anchor}
			keyboard={o.via === 'keyboard'}
			href={href(o)}
			signIn={signedIn ? undefined : signIn}
			confirmComplete={completeJump(o)}
			onselect={(s) => select(o, s)}
			onmute={o.entry
				? o.work.type === 'tv' || o.work.type === 'anime'
					? () => mute(o)
					: undefined
				: signedIn
					? () => dismiss(o)
					: undefined}
			muted={o.entry ? o.entry.notInterested : o.dismissed}
			muteLabels={o.entry ? undefined : [m.entryMenu.notForMe, m.entryMenu.forSuggestions]}
			onlists={signedIn ? (when) => showLists(o.work, when) : undefined}
			onclose={close}
		/>
	{/key}
{/if}

{#if workMenu.lists}
	{#key workMenu.lists}
		<ListSheet work={workMenu.lists} onclose={() => (workMenu.lists = null)} />
	{/key}
{/if}
