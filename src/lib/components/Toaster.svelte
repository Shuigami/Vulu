<script lang="ts">
	import { fly } from 'svelte/transition';
	import { toasts } from '#lib/toast.svelte.ts';
	import RatePrompt from '#lib/components/RatePrompt.svelte';
	import { page } from '$app/state';

	const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
</script>

<!-- Right above the mobile tab bar and the bars over it (--bar-h, bottombar.ts), in the corner on
     wider screens -->
<div
	role="status"
	aria-live="polite"
	class="pointer-events-none fixed inset-x-4 bottom-[calc(var(--nav-h)+max(var(--nav-pad),var(--bar-h,0px))+0.75rem)] z-50 flex flex-col items-center gap-2 transition-[bottom] md:inset-x-auto md:right-6 md:bottom-6 md:items-end"
>
	{#each toasts as t (t.id)}
		<div
			transition:fly={{ y: 16, duration: reduced() ? 0 : 200 }}
			class="pointer-events-auto flex min-h-12 max-w-full items-center rounded-xl bg-ink px-4 py-2 text-sm text-bg shadow-xl"
		>
			<span>{t.message}</span>
		</div>
	{/each}
	<!-- "Rate it" after finishing a work (#123), with the toasts: signed-in pages only -->
	{#if page.data.user}<RatePrompt />{/if}
</div>
