<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';
	import { authErrorMessage } from '#lib/auth-errors.ts';
	import SocialButtons from '#lib/components/SocialButtons.svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form: posted }: PageProps = $props();

	// Back to the page that sent here (a shared link, #82); only same-site paths, like sign-in
	const target = page.url.searchParams.get('redirectTo') ?? '/';
	const redirectTo = target.startsWith('/') && !target.startsWith('//') ? target : '/';
	const back = redirectTo === '/' ? '' : `?redirectTo=${encodeURIComponent(redirectTo)}`;

	// Posted before hydration (#147): the action's answer
	let error = $state('');
	// The client's error, else the action's answer (posted before hydration, #147)
	const shown = $derived(error || (posted?.error ? authErrorMessage(posted.error, m) : ''));
	let pending = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = new FormData(event.currentTarget as HTMLFormElement);
		const username = String(form.get('username'));
		const displayName = String(form.get('displayName')).trim();
		pending = true;
		const { error: err } = await authClient.signUp.email({
			email: String(form.get('email')),
			password: String(form.get('password')),
			name: displayName || username,
			username
		});
		pending = false;
		if (err) {
			error = authErrorMessage(err.code, m);
			return;
		}
		// Reloaded on the way: the auth pages send a signed-in visitor home first. A new library
		// starts with the quick start (#130), unless a page sent here.
		if (redirectTo === '/') return goto(resolve('start'), { invalidateAll: true });
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- validated same-site path
		await goto(redirectTo, { invalidateAll: true });
	}
</script>

<svelte:head><title>{m.signup.title} · Vulu</title></svelte:head>

<h1 class="font-display text-[40px] font-extrabold tracking-tight">{m.signup.title}</h1>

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
		{m.signup.username}
		<input
			name="username"
			value={posted?.username ?? ''}
			autocomplete="username"
			required
			minlength="3"
			maxlength="30"
			pattern="[a-zA-Z0-9_]+"
			title={m.signup.usernameHint}
			class="field"
		/>
	</label>
	<label class="flex flex-col gap-1.5 text-sm font-medium">
		{m.signup.displayName}
		<input name="displayName" autocomplete="name" class="field" value={posted?.displayName ?? ''} />
	</label>
	<label class="flex flex-col gap-1.5 text-sm font-medium">
		{m.signup.password}
		<input
			name="password"
			type="password"
			autocomplete="new-password"
			required
			minlength="8"
			class="field"
		/>
	</label>
	{#if shown}<p role="alert" class="text-sm text-danger">{shown}</p>{/if}
	<button type="submit" disabled={pending} class="mt-1 btn-accent">{m.signup.submit}</button>
</form>

<SocialButtons providers={data.socialProviders} {redirectTo} />

<p class="text-center text-sm text-muted">
	{m.signup.already}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
	<a href="{resolve('login')}{back}" class="font-semibold">{m.nav.signIn}</a>
</p>
