<script lang="ts">
	// The page typed in place: Enter, the tick or leaving the field saves it, Escape gives it up.
	// Mounted within the tap that opens it (flushSync), so iOS brings the keyboard up.
	import { onMount, type Snippet } from 'svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	type Props = {
		value: number | null;
		max: number | null;
		label: string;
		class?: string;
		/** Shown between the field and its tick. */
		after?: Snippet;
		onsave: (n: number) => void;
		onclose: () => void;
	};
	let { value, max, label, class: cls = '', after, onsave, onclose }: Props = $props();

	let input = $state<HTMLInputElement>();
	let closed = false;
	onMount(() => {
		input?.focus();
		input?.select();
	});
	function close(save: boolean) {
		if (closed) return;
		closed = true;
		const n = Number(input?.value);
		if (save && input?.value.trim() && Number.isInteger(n) && n >= 0)
			onsave(max ? Math.min(max, n) : n);
		onclose();
	}
</script>

<input
	bind:this={input}
	type="text"
	inputmode="numeric"
	enterkeyhint="done"
	maxlength="6"
	value={value ?? ''}
	aria-label={label}
	class="field px-1 text-center font-bold tabular-nums {cls}"
	oninput={(e) => (e.currentTarget.value = e.currentTarget.value.replace(/\D/g, ''))}
	onchange={(e) => e.stopPropagation()}
	onkeydown={(e) => {
		if (e.key !== 'Enter' && e.key !== 'Escape') return;
		e.preventDefault();
		close(e.key === 'Enter');
	}}
	onblur={() => close(true)}
/>
{@render after?.()}
<button
	type="button"
	aria-label={m.books.confirmEdit}
	class="grid size-11 shrink-0 cursor-pointer place-items-center"
	onclick={() => close(true)}
	><span class="grid h-8 w-11 place-items-center rounded-xl bg-ink text-bg"
		><svg
			aria-hidden="true"
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2.6"
			stroke-linecap="round"
			stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
		></span
	></button
>
