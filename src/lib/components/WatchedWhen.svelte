<script lang="ts">
	import { fade } from 'svelte/transition';
	import { completion } from '#lib/completion.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { MediaType } from '#lib/labels.ts';
	import { motion } from '#lib/motion.ts';

	/**
	 * The date assumed for a work just added as already seen (seenLongAgo), and only what it could
	 * be instead. `onleave` once it had its moment (6 s): counted again after each change (`choice`,
	 * `restart`), not while a change is saved (`busy`) nor with the date sheet open. Meant to share a
	 * grid cell with the line that follows it, faded in after `motion(150)`.
	 */
	let {
		type,
		choice,
		busy = false,
		restart,
		onpick,
		onother,
		onleave,
		class: cls = ''
	}: {
		type: MediaType;
		choice: 'unknown' | 'today';
		busy?: boolean;
		restart?: unknown;
		onpick: (choice: 'unknown' | 'today') => void;
		onother: () => void;
		onleave: () => void;
		class?: string;
	} = $props();

	const LEAVE_MS = 6000;
	const m = $derived(i18n.m);
	const read = $derived(type === 'manga' || type === 'book');
	const other = $derived(choice === 'unknown' ? 'today' : 'unknown');

	let group = $state<HTMLElement>();
	$effect(() => {
		void [choice, restart];
		if (completion.target || busy) return;
		const leave = () => {
			// Not under a keyboard user's focus
			if (group?.querySelector(':focus-visible')) timer = setTimeout(leave, LEAVE_MS);
			else onleave();
		};
		let timer = setTimeout(leave, LEAVE_MS);
		return () => clearTimeout(timer);
	});
</script>

<div
	bind:this={group}
	role="group"
	aria-label={m.completion.title(read)}
	class="flex flex-wrap items-center gap-1.5 text-[13px] sm:text-sm {cls}"
	out:fade={{ duration: motion(150) }}
>
	<span aria-live="polite" class="mr-auto font-semibold">{m.completion.assumed(choice, read)}</span>
	<!-- One button for both choices: it keeps the focus when they swap -->
	<button
		type="button"
		class="btn-ghost min-h-9 rounded-lg px-3 text-[13px]"
		onclick={() => !busy && onpick(other)}
		>{other === 'today' ? m.completion.today : m.completion.noDate}</button
	>
	<button
		type="button"
		class="btn-ghost min-h-9 rounded-lg px-3 text-[13px]"
		onclick={() => onother()}>{m.completion.more}</button
	>
</div>
