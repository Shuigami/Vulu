<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	// Signed-out visitors of a shared link (#82): a call to sign up that fits what they opened.
	// After signing up (or in), they come back to `back`, this page by default.
	let {
		title,
		text,
		back = page.url.pathname + page.url.search
	}: { title: string; text: string; back?: string } = $props();
	const query = $derived(`?redirectTo=${encodeURIComponent(back)}`);
</script>

<aside
	class="flex flex-col gap-3 card border-accent/40 p-5 max-sm:p-4 sm:flex-row sm:items-center sm:gap-5"
>
	<div class="flex-1">
		<p class="font-display text-xl font-bold">{title}</p>
		<p class="mt-1 text-sm text-muted">{text}</p>
	</div>
	<div class="flex flex-wrap gap-2">
		<!-- eslint-disable svelte/no-navigation-without-resolve -- query on a resolved path -->
		<a href="{resolve('signup')}{query}" class="btn-accent px-5">{m.signup.submit}</a>
		<a href="{resolve('login')}{query}" class="btn-ghost">{m.prompt.signIn}</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>
</aside>
