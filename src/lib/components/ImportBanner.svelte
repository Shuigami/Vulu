<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ImportStatus, { type ImportState } from '#lib/components/ImportStatus.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { IMPORT_NAMES } from '#lib/labels.ts';

	/** The import running, or finished lately, on the home page. Hidden per device once read. */
	type Job = ImportState & { id: number; source: string; left: number };
	let { job: first }: { job: Job } = $props();
	const m = $derived(i18n.m);
	const KEY = 'import-read';

	let polled = $state<Job | null>(null);
	const job = $derived(polled && polled.id >= first.id ? polled : first);
	const active = $derived(job.status === 'pending' || job.status === 'running');
	const name = $derived(IMPORT_NAMES[job.source] ?? job.source);
	let read = $state<number | null>(null);
	onMount(() => (read = Number(localStorage.getItem(KEY)) || 0));

	$effect(() => {
		if (!active) return;
		const timer = setInterval(async () => {
			const next = await fetch(resolve('import/status'))
				.then((r) => (r.ok ? r.json() : null))
				.catch(() => null);
			if (!next) return;
			polled = next;
			// Its works are in the library now
			if (next.status === 'done') void invalidateAll();
		}, 3000);
		return () => clearInterval(timer);
	});
	function dismiss() {
		localStorage.setItem(KEY, String(job.id));
		read = job.id;
	}
</script>

{#if active || (read !== null && read < job.id)}
	<section class="relative card p-4 text-sm" aria-live="polite">
		<p class="pr-10 font-semibold text-ink">
			{active
				? m.imports.homeRunning(name)
				: job.status === 'done'
					? m.imports.homeDone(name)
					: m.imports.homeFailed(name)}
		</p>
		<ImportStatus {job} />
		<a href={resolve('import')} class="mt-2 inline-block font-semibold"
			>{job.left && !active ? m.imports.homeLeft(job.left) : m.imports.homeDetails} →</a
		>
		{#if !active}
			<button
				type="button"
				onclick={dismiss}
				aria-label={m.imports.homeDismiss}
				class="absolute top-1.5 right-1.5 grid size-10 cursor-pointer place-items-center rounded-full text-lg text-muted hover:bg-surface-2 hover:text-ink"
				>×</button
			>
		{/if}
	</section>
{/if}
