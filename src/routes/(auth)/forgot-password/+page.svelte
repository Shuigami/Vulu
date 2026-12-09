<script lang="ts">
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import { authErrorMessage } from '#lib/auth-errors.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { PageProps } from './$types';

	const m = $derived(i18n.m);

	// Posted before hydration (#147): the action's answer
	let { form: posted }: PageProps = $props();

	let sent = $state(false);
	let error = $state('');
	// The client's error, else the action's answer (posted before hydration, #147)
	const shown = $derived(
		error || (posted && 'error' in posted ? authErrorMessage(posted.error, m) : '')
	);
	let pending = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = new FormData(event.currentTarget as HTMLFormElement);
		pending = true;
		const { error: err } = await authClient.requestPasswordReset({
			email: String(form.get('email')),
			// Absolute path: Better Auth checks it against the app origin
			redirectTo: '/reset-password'
		});
		pending = false;
		if (err) error = authErrorMessage(err.code, m);
		else sent = true;
	}
</script>

<svelte:head><title>{m.forgot.title} · Vulu</title></svelte:head>

<h1 class="font-display text-[40px] leading-tight font-extrabold tracking-tight">
	{m.forgot.title}
</h1>

{#if sent || (posted && 'sent' in posted)}
	<p role="status" class="text-sm">
		{m.forgot.sent}
	</p>
{:else}
	<p class="text-sm text-muted">
		{m.forgot.intro}
	</p>
	<form method="post" class="flex flex-col gap-3.5" onsubmit={submit}>
		<label class="flex flex-col gap-1.5 text-sm font-medium">
			{m.login.email}
			<input name="email" type="email" autocomplete="email" required class="field" />
		</label>
		{#if shown}<p role="alert" class="text-sm text-danger">{shown}</p>{/if}
		<button type="submit" disabled={pending} class="mt-1 btn-accent">{m.forgot.submit}</button>
	</form>
{/if}

<p class="text-center text-sm text-muted">
	<a href={resolve('login')} class="font-semibold">{m.forgot.back}</a>
</p>
