<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';
	import { authErrorMessage } from '#lib/auth-errors.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { PageProps } from './$types';

	const m = $derived(i18n.m);

	// Posted before hydration (#147): the action's answer
	let { form: posted }: PageProps = $props();

	// Better Auth redirects here with ?token=… or ?error=INVALID_TOKEN
	const token = page.url.searchParams.get('token');
	const linkError = page.url.searchParams.get('error');
	let error = $state('');
	// The client's error, else the action's answer (posted before hydration, #147)
	const shown = $derived(
		error ||
			(posted?.error === 'mismatch'
				? m.reset.mismatch
				: posted?.error
					? authErrorMessage(posted.error, m)
					: '')
	);
	let pending = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = new FormData(event.currentTarget as HTMLFormElement);
		const newPassword = String(form.get('password'));
		if (newPassword !== form.get('confirm')) {
			error = m.reset.mismatch;
			return;
		}
		pending = true;
		const { error: err } = await authClient.resetPassword({ newPassword, token: token! });
		pending = false;
		if (err) {
			error = authErrorMessage(err.code, m);
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path
		await goto(`${resolve('login')}?reset=1`);
	}
</script>

<svelte:head><title>{m.reset.title} · Vulu</title></svelte:head>

<h1 class="font-display text-[40px] leading-tight font-extrabold tracking-tight">
	{m.reset.title}
</h1>

{#if !token || linkError}
	<p role="alert" class="text-sm text-danger">
		{m.reset.invalid}
	</p>
	<p class="text-center text-sm">
		<a href={resolve('forgot-password')} class="font-semibold">{m.reset.newLink}</a>
	</p>
{:else}
	<!-- POST: submitted before hydration, a GET would put the password in the URL -->
	<form method="post" class="flex flex-col gap-3.5" onsubmit={submit}>
		<label class="flex flex-col gap-1.5 text-sm font-medium">
			{m.reset.title}
			<input
				name="password"
				type="password"
				autocomplete="new-password"
				minlength="8"
				required
				class="field"
			/>
		</label>
		<label class="flex flex-col gap-1.5 text-sm font-medium">
			{m.reset.confirm}
			<input
				name="confirm"
				type="password"
				autocomplete="new-password"
				minlength="8"
				required
				class="field"
			/>
		</label>
		{#if shown}<p role="alert" class="text-sm text-danger">{shown}</p>{/if}
		<button type="submit" disabled={pending} class="mt-1 btn-accent">{m.reset.submit}</button>
	</form>
	<p class="text-center text-[13px] text-muted">{m.reset.sessions}</p>
{/if}
