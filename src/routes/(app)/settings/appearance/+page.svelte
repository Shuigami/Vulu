<script lang="ts">
	import { haptic, hapticSupport, HAPTICS_KEY, setHapticsEnabled } from '#lib/haptics.ts';
	import LocalePicker from '#lib/components/LocalePicker.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);

	// Haptics: a per-device choice, kept in localStorage (src/lib/haptics.ts)
	let haptics = $state(true);
	let support = $state<ReturnType<typeof hapticSupport> | null>(null);
	$effect(() => {
		support = hapticSupport();
		try {
			haptics = localStorage.getItem(HAPTICS_KEY) !== 'off';
		} catch {
			// Storage blocked: the default stays
		}
	});
	function toggleHaptics(on: boolean) {
		haptics = on;
		setHapticsEnabled(on);
		if (on) haptic('success');
	}

	// Theme: stored in the `theme` cookie (read by hooks.server.ts); "system" removes it
	const themes = ['system', 'light', 'dark'] as const;
	let theme = $derived(data.theme);
	function setTheme(value: typeof theme) {
		theme = value;
		const root = document.documentElement;
		if (value === 'system') {
			delete root.dataset.theme;
			document.cookie = 'theme=; path=/; max-age=0; samesite=lax';
		} else {
			root.dataset.theme = value;
			document.cookie = `theme=${value}; path=/; max-age=31536000; samesite=lax`;
		}
	}

	// Page width: the `layout` cookie (read by hooks.server.ts), applied at once through data-layout
	let wide = $derived(data.wide);
	function setWide(value: boolean) {
		wide = value;
		const root = document.documentElement;
		if (value) {
			root.dataset.layout = 'wide';
			document.cookie = 'layout=wide; path=/; max-age=31536000; samesite=lax';
		} else {
			delete root.dataset.layout;
			document.cookie = 'layout=; path=/; max-age=0; samesite=lax';
		}
	}
</script>

<section class="flex flex-col gap-3 card p-5 max-sm:p-4" aria-labelledby="theme-title">
	<h2 id="theme-title" class="h2">{m.settings.appearance}</h2>
	<div class="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="theme-title">
		{#each themes as t (t)}
			<button
				type="button"
				role="radio"
				aria-checked={theme === t}
				class={theme === t ? 'chip-on' : 'chip'}
				onclick={() => setTheme(t)}>{m.settings.themes[t]}</button
			>
		{/each}
	</div>
	<p class="text-[13px] text-muted">
		{m.settings.systemHelp}
	</p>
	<h3 id="layout-title" class="mt-2 font-semibold">{m.settings.layout}</h3>
	<div class="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="layout-title">
		{#each [false, true] as w (w)}
			<button
				type="button"
				role="radio"
				aria-checked={wide === w}
				class={wide === w ? 'chip-on' : 'chip'}
				onclick={() => setWide(w)}>{m.settings.layouts[w ? 'wide' : 'normal']}</button
			>
		{/each}
	</div>
	<p class="text-[13px] text-muted">{m.settings.layoutHelp}</p>
	<label class="flex min-h-11 items-start gap-2.5 text-sm">
		<input
			type="checkbox"
			checked={haptics}
			onchange={(e) => toggleHaptics(e.currentTarget.checked)}
			class="mt-0.5 size-4 accent-accent"
		/>
		<span
			><strong>{m.settings.haptics}</strong><br /><span class="text-muted"
				>{m.settings.hapticsHelp}</span
			></span
		>
	</label>
	<div class="flex flex-wrap items-center gap-3">
		<button
			type="button"
			class="btn-ghost min-h-10 text-sm"
			disabled={!haptics || support === 'none' || support === 'ios-old'}
			onclick={() => haptic('success')}>{m.settings.try}</button
		>
		<p class="text-[13px] text-muted">
			{#if support === 'vibrate'}
				{m.settings.vibrate}
			{:else if support === 'ios'}
				{m.settings.ios}
			{:else if support === 'ios-old'}
				{m.settings.iosOld}
			{:else if support === 'none'}
				{m.settings.noHaptics}
			{/if}
		</p>
	</div>
</section>

<section class="flex flex-col gap-3 card p-5 max-sm:p-4" aria-labelledby="language-title">
	<h2 id="language-title" class="h2">{m.common.language}</h2>
	<LocalePicker names />
	<p class="text-[13px] text-muted">{m.settings.languageHelp}</p>
</section>
