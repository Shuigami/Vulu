<script lang="ts">
	import { sheetdrag } from '#lib/sheet.ts';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { deserialize } from '$app/forms';
	import { completion, type CompletedOn } from '#lib/completion.svelte.ts';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';

	const m = $derived(i18n.m);

	let dialog = $state<HTMLDialogElement>();
	let pending = $state(false);
	// "Or another date": one field that follows the precision picked
	let precision = $state<'day' | 'month' | 'year' | 'unknown'>('day');
	let value = $state('');

	const target = $derived(completion.target);
	const read = $derived(target?.type === 'manga' || target?.type === 'book');
	// Plain dates, read in UTC so server and browser agree
	const today = new Date().toISOString().slice(0, 10);
	const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
	const format = $derived(
		new Intl.DateTimeFormat(intlLocale[i18n.locale], {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		})
	);
	const show = (d: string) => format.format(new Date(d));
	// Unknown to the page (left out): offered without its date; none (null) or to come: hidden
	const release = $derived(target?.release);
	const precisions = $derived([
		['day', m.completion.precisions.day],
		['month', m.completion.precisions.month],
		['year', m.completion.precisions.year],
		['unknown', m.completion.unknown]
	] as const);

	$effect(() => {
		if (target && !dialog?.open) {
			precision = 'day';
			value = '';
			dialog?.showModal();
		}
	});

	async function pick(choice: string, v = '') {
		const t = target;
		if (!t || pending) return;
		pending = true;
		const action = `${resolve('/(app)/media/[id]', { id: String(t.mediaId) })}?/completedDate`;
		const res = await postAction(action, {
			choice,
			value: v,
			...(t.eventId && { eventId: t.eventId }),
			...(t.add && { mode: 'add' })
		}).catch(() => null);
		const result = res?.ok ? deserialize(await res.text()) : null;
		pending = false;
		if (result?.type !== 'success') return toastError(m.completion.failed);
		t.onset?.(result.data?.completed as CompletedOn);
		dialog?.close();
		done();
		await invalidateAll();
	}
</script>

<!-- A sheet from the bottom on phones, a centred dialog on wider screens -->
<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby="completion-title"
	onclose={() => (completion.target = null)}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[26rem] md:rounded-2xl md:border"
>
	<div
		class="flex flex-col gap-4 p-4 pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))] sm:p-5"
	>
		<span aria-hidden="true" class="h-1.5 w-10 self-center rounded-full bg-line md:hidden"></span>
		<div class="flex items-center justify-between gap-3">
			<h2 id="completion-title" class="h2">
				{target?.add ? m.views.addTitle(read) : m.completion.title(read)}
			</h2>
			<button
				type="button"
				class="-mr-2 grid size-11 cursor-pointer place-items-center rounded-full text-muted hover:text-ink"
				aria-label={m.common.close}
				onclick={() => dialog?.close()}
				><svg
					aria-hidden="true"
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2.2"
					stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg
				></button
			>
		</div>

		<!-- One tap for the usual answers -->
		<div class="grid grid-cols-2 gap-2">
			<button
				type="button"
				class="btn-ghost flex-col items-start gap-0.5 rounded-2xl py-2"
				disabled={pending}
				onclick={() => pick('today')}
				>{m.completion.today}<small class="text-xs font-medium text-muted">{show(today)}</small
				></button
			>
			<button
				type="button"
				class="btn-ghost flex-col items-start gap-0.5 rounded-2xl py-2"
				disabled={pending}
				onclick={() => pick('yesterday')}
				>{m.completion.yesterday}<small class="text-xs font-medium text-muted"
					>{show(yesterday)}</small
				></button
			>
			{#if release !== null && (!release || release <= today)}
				<button
					type="button"
					class="col-span-2 btn-ghost flex-col items-start gap-0.5 rounded-2xl py-2"
					disabled={pending}
					onclick={() => pick('release')}
					>{m.completion.atRelease}{#if release}<small class="text-xs font-medium text-muted"
							>{show(release)}</small
						>{/if}</button
				>
			{/if}
		</div>

		<!-- Or a date, as precise as remembered -->
		<form
			class="flex flex-col gap-2.5"
			onsubmit={(e) => {
				e.preventDefault();
				pick(precision, precision === 'unknown' ? '' : value);
			}}
		>
			<span class="text-[13px] font-semibold text-muted">{m.completion.other}</span>
			<div
				role="radiogroup"
				aria-label={m.completion.precision}
				class="flex gap-1 rounded-2xl border border-line bg-bg p-1"
			>
				{#each precisions as [p, label] (p)}
					<label
						class="relative flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-xl px-1 text-center text-[13px] font-semibold text-muted has-checked:bg-ink has-checked:text-bg has-focus-visible:outline-2 has-focus-visible:outline-accent"
						><input
							type="radio"
							name="precision"
							value={p}
							bind:group={precision}
							onchange={() => (value = '')}
							class="sr-only"
						/>{label}</label
					>
				{/each}
			</div>
			<div class="flex gap-2">
				{#if precision !== 'unknown'}
					<label class="min-w-0 flex-1">
						<span class="sr-only">{precisions.find(([p]) => p === precision)?.[1]}</span>
						{#if precision === 'day'}
							<input type="date" required max={today} bind:value class="field w-full" />
						{:else if precision === 'month'}
							<!-- YYYY-MM where type="month" is not supported -->
							<input
								type="month"
								required
								max={today.slice(0, 7)}
								pattern={'\\d{4}-\\d{2}'}
								placeholder="2024-03"
								bind:value
								class="field w-full"
							/>
						{:else}
							<input
								type="number"
								required
								min="1900"
								max={today.slice(0, 4)}
								bind:value
								class="field w-full"
							/>
						{/if}
					</label>
				{/if}
				<button class="btn-accent {precision === 'unknown' ? 'flex-1' : ''}" disabled={pending}
					>{m.completion.set}</button
				>
			</div>
		</form>
	</div>
</dialog>
