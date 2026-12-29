<script lang="ts" generics="T">
	// `{#await}` that remembers: back on a page, what the promise gave last time shows at once,
	// then what it gives now
	import type { Snippet } from 'svelte';
	import { recall, remember } from '#lib/recall.ts';

	let {
		id,
		promise,
		pending,
		children
	}: {
		id: string;
		/** Null: unavailable; what was there stays. */
		promise: Promise<T | null>;
		pending?: Snippet;
		children: Snippet<[T | null]>;
	} = $props();

	// svelte-ignore state_referenced_locally
	let value = $state.raw<T | null | undefined>(recall<T>(id));
	$effect(() => {
		let gone = false;
		const key = id;
		void promise
			.catch(() => null)
			.then((v) => {
				if (gone) return;
				if (v !== null) remember(key, v);
				value = v ?? value ?? null;
			});
		return () => (gone = true);
	});
</script>

{#if value === undefined}{@render pending?.()}{:else}{@render children(value)}{/if}
