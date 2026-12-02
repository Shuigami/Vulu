<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { deserialize } from '$app/forms';
	import { completion } from '#lib/completion.svelte.ts';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { postAction, toast, toastError } from '#lib/toast.svelte.ts';

	const m = $derived(i18n.m);

	let dialog = $state<HTMLDialogElement>();
	let pending = $state(false);
	let day = $state('');
	let month = $state('');
	let year = $state('');

	const target = $derived(completion.target);
	const read = $derived(target?.type === 'manga' || target?.type === 'book');
	// Plain dates, read in UTC so server and browser agree
	const today = new Date().toISOString().slice(0, 10);
	const release = $derived(
		target?.release &&
			new Intl.DateTimeFormat(intlLocale[i18n.locale], {
				day: 'numeric',
				month: 'short',
				year: 'numeric',
				timeZone: 'UTC'
			}).format(new Date(target.release))
	);

	$effect(() => {
		if (target && !dialog?.open) {
			day = month = year = '';
			dialog?.showModal();
		}
	});

	async function pick(choice: string, value = '') {
		if (!target || pending) return;
		pending = true;
		const action = `${resolve('/(app)/media/[id]', { id: String(target.mediaId) })}?/completedDate`;
		const res = await postAction(action, {
			choice,
			value,
			...(target.eventId && { eventId: target.eventId }),
			...(target.add && { mode: 'add' })
		}).catch(() => null);
		const result = res?.ok ? deserialize(await res.text()) : null;
		pending = false;
		if (result?.type !== 'success') return toastError(m.completion.failed);
		dialog?.close();
		toast(target.add ? m.views.added(read) : m.completion.saved);
		await invalidateAll();
	}
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="completion-title"
	onclose={() => (completion.target = null)}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60"
>
	<div class="flex flex-col gap-3 p-5">
		<h2 id="completion-title" class="h2 text-xl">
			{target?.add ? m.views.addTitle(read) : m.completion.title(read)}
		</h2>
		<div class="grid grid-cols-2 gap-2">
			<button type="button" class="btn-ghost" disabled={pending} onclick={() => pick('today')}
				>{m.completion.today}</button
			>
			<button type="button" class="btn-ghost" disabled={pending} onclick={() => pick('yesterday')}
				>{m.completion.yesterday}</button
			>
			{#if target?.release !== null && (!target?.release || target.release <= today)}
				<button
					type="button"
					class="col-span-2 btn-ghost"
					disabled={pending}
					onclick={() => pick('release')}
					>{m.completion.atRelease}{#if release}<span class="text-muted">&nbsp;· {release}</span
						>{/if}</button
				>
			{/if}
		</div>
		<!-- Native fields only: a day, a month (YYYY-MM where type="month" is not supported), a year -->
		<form
			class="flex items-end gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				pick('day', day);
			}}
		>
			<label class="flex flex-1 flex-col gap-1 text-[13px] text-muted"
				>{m.completion.day}
				<input type="date" required max={today} bind:value={day} class="field min-h-10" /></label
			>
			<button class="btn-ghost" disabled={pending}>{m.completion.set}</button>
		</form>
		<form
			class="flex items-end gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				pick('month', month);
			}}
		>
			<label class="flex flex-1 flex-col gap-1 text-[13px] text-muted"
				>{m.completion.month}
				<input
					type="month"
					required
					max={today.slice(0, 7)}
					pattern={'\\d{4}-\\d{2}'}
					placeholder="2024-03"
					bind:value={month}
					class="field min-h-10"
				/></label
			>
			<button class="btn-ghost" disabled={pending}>{m.completion.set}</button>
		</form>
		<form
			class="flex items-end gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				pick('year', year);
			}}
		>
			<label class="flex flex-1 flex-col gap-1 text-[13px] text-muted"
				>{m.completion.year}
				<input
					type="number"
					required
					min="1900"
					max={today.slice(0, 4)}
					bind:value={year}
					class="field min-h-10"
				/></label
			>
			<button class="btn-ghost" disabled={pending}>{m.completion.set}</button>
		</form>
		<div class="flex justify-between gap-2 pt-1">
			<button type="button" class="btn-ghost" disabled={pending} onclick={() => pick('unknown')}
				>{m.completion.unknown}</button
			>
			<button type="button" class="btn-ghost" onclick={() => dialog?.close()}
				>{m.common.cancel}</button
			>
		</div>
	</div>
</dialog>
