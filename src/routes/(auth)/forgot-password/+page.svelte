<script lang="ts">
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import { authErrorMessage } from '#lib/auth-errors.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let sent = $state(false);
	let error = $state('');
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

{#if sent}
	<p role="status" class="text-sm">
		{m.forgot.sent}
	</p>
{:else}
	<p class="text-sm text-muted">
		{m.forgot.intro}
	</p>
	<form class="flex flex-col gap-3.5" onsubmit={submit}>
		<label class="flex flex-col gap-1.5 text-sm font-medium">
			{m.login.email}
			<input name="email" type="email" autocomplete="email" required class="field" />
		</label>
		{#if error}<p role="alert" class="text-sm text-danger">{error}</p>{/if}
		<button type="submit" disabled={pending} class="mt-1 btn-accent">{m.forgot.submit}</button>
	</form>
{/if}

<p class="text-center text-sm text-muted">
	<a href={resolve('login')} class="font-semibold">{m.forgot.back}</a>
</p>
