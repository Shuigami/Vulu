<script lang="ts">
	import { onMount } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	/** A password input with an eye to show what was typed; its label is beside it: the eye must not be part of it. */
	let {
		label,
		labelClass = 'font-medium',
		value = $bindable(''),
		...rest
	}: Omit<HTMLInputAttributes, 'type' | 'id'> & { label: string; labelClass?: string } = $props();
	const id = $props.id();
	let shown = $state(false);
	let ready = $state(false);
	// Without JavaScript the eye would do nothing
	onMount(() => {
		ready = true;
	});
</script>

<div class="flex flex-col gap-1.5 text-sm">
	<label for={id} class={labelClass}>{label}</label>
	<span class="relative flex">
		<input
			{...rest}
			{id}
			bind:value
			type={shown ? 'text' : 'password'}
			autocapitalize="none"
			autocorrect="off"
			spellcheck="false"
			class="field w-full {ready ? 'pr-12' : ''}"
		/>
		{#if ready}
			<!-- The wrapper is placed, not the button: iOS makes buttons relative (haptics.ts) -->
			<span class="absolute inset-y-0 right-0 flex">
				<button
					type="button"
					class="grid w-11 cursor-pointer place-items-center rounded-xl text-muted hover:text-ink"
					aria-label={shown ? m.signup.hidePassword : m.signup.showPassword}
					onclick={() => (shown = !shown)}
				>
					<svg
						aria-hidden="true"
						width="20"
						height="20"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle
							cx="12"
							cy="12"
							r="3"
						/>{#if shown}<path d="M4 4l16 16" />{/if}</svg
					>
				</button>
			</span>
		{/if}
	</span>
</div>
