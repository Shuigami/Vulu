<script lang="ts">
	import LocalePicker from '#lib/components/LocalePicker.svelte';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';
	import type { LayoutProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { children }: LayoutProps = $props();
	// Decorative stand-ins for posters (no network call on the sign-in page).
	const tiles = ['#3b4a6b', '#6b3b4a', '#2f5d50', '#6a5530', '#4b3b6b', '#5a4636'];
</script>

<div class="flex min-h-screen flex-wrap max-sm:content-start">
	<section
		aria-hidden="true"
		class="relative flex flex-[1_1_520px] flex-col justify-between overflow-hidden bg-surface px-6 py-4 sm:min-h-64 sm:p-12"
	>
		<!-- Phones (#177): the name alone on one line, the form right under it -->
		<p class="font-display text-[26px] font-extrabold tracking-tight sm:text-[34px]">
			vulu<span class="text-accent">.</span>
		</p>
		<!-- The poster wall fills the space left between the texts and never sets the page height -->
		<div class="relative -mx-10 my-8 min-h-48 flex-1 overflow-hidden mask-y-from-85% max-sm:hidden">
			<div class="absolute inset-x-0 top-1/2 grid -translate-y-1/2 -rotate-6 grid-cols-4 gap-3.5">
				{#each [...tiles, ...tiles].slice(0, 12) as tint, i (i)}
					<div class="aspect-[2/3] rounded-xl" style:background={tint}></div>
				{/each}
			</div>
		</div>
		<p
			class="max-w-[16ch] font-display text-[28px] leading-tight font-bold tracking-tight max-sm:hidden sm:text-[34px]"
		>
			{m.authLayout.tagline}
		</p>
	</section>
	<main class="flex flex-[1_1_420px] items-start justify-center px-6 py-6 sm:items-center sm:py-12">
		<div class="flex w-full max-w-sm flex-col gap-6">
			<div class="flex items-center justify-end gap-3 text-sm">
				<LocalePicker />
				<ThemeToggle />
			</div>
			{@render children()}
		</div>
	</main>
</div>
