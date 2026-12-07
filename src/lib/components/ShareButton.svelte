<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { done } from '#lib/toast.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	// The system share sheet on phones, otherwise the link is copied
	let {
		title,
		text = '',
		path = page.url.pathname,
		class: cls = 'btn-ghost',
		label,
		children
	}: {
		title: string;
		text?: string;
		path?: string;
		class?: string;
		/** Accessible name when `children` is an icon alone. */
		label?: string;
		children?: Snippet;
	} = $props();

	// No toast: the button itself says the link was copied, for a moment
	let copied = $state(false);

	async function share() {
		const url = new URL(path, page.url.origin).href;
		if (navigator.share) {
			try {
				await navigator.share({ title, text, url });
			} catch {
				// Closed by the user
			}
			return;
		}
		await navigator.clipboard.writeText(url);
		done();
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
</script>

<button type="button" class={cls} aria-label={label} onclick={share}
	>{#if copied}{m.common.linkCopied}{:else if children}{@render children()}{:else}{m.common
			.share}{/if}</button
>
