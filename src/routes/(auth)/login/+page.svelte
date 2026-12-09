<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';
	import { authErrorMessage } from '#lib/auth-errors.ts';
	import SocialButtons from '#lib/components/SocialButtons.svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form: posted }: PageProps = $props();

	// Only same-site paths, to avoid an open redirect.
	const target = page.url.searchParams.get('redirectTo') ?? '/';
	const redirectTo = target.startsWith('/') && !target.startsWith('//') ? target : '/';

	const reset = page.url.searchParams.has('reset');
	const oauthError = page.url.searchParams.get('error');
	// Posted before hydration (#147): the action's answer
	let error = $state('');
	// The client's error, else the action's answer (posted before hydration, #147)
	const shown = $derived(
		error || (posted?.error || oauthError ? authErrorMessage(posted?.error ?? oauthError, m) : '')
	);
	let pending = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = new FormData(event.currentTarget as HTMLFormElement);
		pending = true;
		const { error: err } = await authClient.signIn.email({
			email: String(form.get('email')),
			password: String(form.get('password'))
		});
		pending = false;
		if (err) {
			error = authErrorMessage(err.code, m);
			return;
		}
		await invalidateAll();
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- validated same-site path from ?redirectTo
		await goto(redirectTo);
	}
</script>

<svelte:head><title>{m.login.title} · Vulu</title></svelte:head>

<h1 class="font-display text-[40px] font-extrabold tracking-tight">{m.login.title}</h1>
{#if redirectTo !== '/'}
	<!-- Sent here by an action that needs an account (add, rate, follow…) -->
	<p class="-mt-3 text-muted">
		{m.login.needAccount}
	</p>
{/if}

<!-- POST: submitted before hydration, a GET would put the password in the URL -->
<form method="post" class="flex flex-col gap-3.5" onsubmit={submit}>
	<label class="flex flex-col gap-1.5 text-sm font-medium">
		{m.login.email}
		<input
			name="email"
			type="email"
			autocomplete="email"
			required
			class="field"
			value={posted?.email ?? ''}
		/>
	</label>
	<label class="flex flex-col gap-1.5 text-sm font-medium">
		{m.login.password}
		<input name="password" type="password" autocomplete="current-password" required class="field" />
	</label>
	<a href={resolve('forgot-password')} class="-mt-1 self-end text-[13px] text-muted"
		>{m.login.forgot}</a
	>
	{#if reset}<p role="status" class="text-sm text-success">
			{m.login.changed}
		</p>{/if}
	{#if shown}<p role="alert" class="text-sm text-danger">{shown}</p>{/if}
	<button type="submit" disabled={pending} class="mt-1 btn-accent">{m.nav.signIn}</button>
</form>

<SocialButtons providers={data.socialProviders} {redirectTo} />

<p class="text-center text-sm text-muted">
	{m.login.noAccount}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- validated same-site path -->
	<a
		href="{resolve('signup')}{redirectTo === '/'
			? ''
			: `?redirectTo=${encodeURIComponent(redirectTo)}`}"
		class="font-semibold">{m.login.signUp}</a
	>
</p>
