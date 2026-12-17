<script lang="ts" generics="T extends string | number">
	import { enhance } from '$app/forms';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { autosave } from './autosave';

	// One setting's choices, saved as soon as one is picked (#186); a button without JavaScript.
	// The help of the chosen option only, so the list stays short.
	let {
		name,
		legend,
		value,
		options,
		note,
		action = '?/preferences'
	}: {
		name: string;
		legend: string;
		value: T;
		options: { value: T; label: string; help?: string }[];
		note?: string;
		action?: string;
	} = $props();
	const m = $derived(i18n.m);
	let current = $derived(value);
	let previous: T;
</script>

<form
	method="post"
	{action}
	use:enhance={autosave(
		() => (current = previous),
		() => m.settings.notSaved
	)}
>
	<fieldset class="flex flex-col">
		<legend class="mb-2 h2">{legend}</legend>
		{#each options as o (o.value)}
			<label class="flex min-h-11 items-start gap-3 py-2 text-sm">
				<input
					type="radio"
					{name}
					value={o.value}
					checked={current === o.value}
					onchange={(e) => {
						previous = current;
						current = o.value;
						e.currentTarget.form?.requestSubmit();
					}}
					class="mt-0.5 size-4 shrink-0 accent-accent"
				/>
				<span class="flex flex-col gap-0.5">
					<strong>{o.label}</strong>
					{#if o.help && current === o.value}<span class="text-muted">{o.help}</span>{/if}
				</span>
			</label>
		{/each}
		{#if note}<p class="mt-1 text-[13px] text-muted">{note}</p>{/if}
		<noscript><button class="mt-3 btn-ink">{m.common.save}</button></noscript>
	</fieldset>
</form>
