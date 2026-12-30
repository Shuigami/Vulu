<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { authClient } from '#lib/auth-client.ts';
	import { authErrorMessage } from '#lib/auth-errors.ts';
	import SocialButtons from '#lib/components/SocialButtons.svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	import PasswordField from '#lib/components/PasswordField.svelte';
	import { USERNAME_MAX, USERNAME_RE, usernameFrom } from '#lib/username.ts';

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

	// The username, put right as it is typed, then looked up
	let field: HTMLInputElement;
	let username = '';
	let free = $state<boolean | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	function typed(e: Event) {
		// An accent being composed (´ then e) is left alone until its letter is there
		if ('isComposing' in e && e.isComposing) return;
		putRight(field);
	}
	// Typed before the page was hydrated
	onMount(() => {
		if (field.value) putRight(field);
	});
	function putRight(input: HTMLInputElement) {
		const caret = usernameFrom(input.value.slice(0, input.selectionStart ?? undefined)).length;
		const name = usernameFrom(input.value);
		if (name !== input.value) {
			input.value = name;
			input.setSelectionRange(caret, caret);
		}
		username = name;
		free = null;
		clearTimeout(timer);
		if (USERNAME_RE.test(name)) timer = setTimeout(() => void lookUp(name), 300);
	}
	async function lookUp(name: string) {
		try {
			const res = await fetch(`${resolve('signup/username')}?name=${name}`);
			// Typed on meanwhile: this answer is about another name
			if (res.ok && name === username) free = (await res.json()).free;
		} catch {
			// Only a hint: the sign-up says so if it is taken
		}
	}
	let password = $state('');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = new FormData(event.currentTarget as HTMLFormElement);
		const username = String(form.get('username'));
		pending = true;
		const { error: err } = await authClient.signUp.email({
			email: String(form.get('email')),
			password: String(form.get('password')),
			name: username,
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
			defaultValue={posted?.email ?? ''}
		/>
	</label>
	<div class="flex flex-col gap-1.5">
		<label class="flex flex-col gap-1.5 text-sm font-medium">
			{m.signup.username}
			<input
				name="username"
				bind:this={field}
				defaultValue={posted?.username ?? ''}
				oninput={typed}
				oncompositionend={typed}
				autocomplete="username"
				autocapitalize="none"
				autocorrect="off"
				spellcheck="false"
				required
				minlength="3"
				maxlength={USERNAME_MAX}
				pattern="[a-zA-Z0-9_]+"
				aria-describedby="username-hint"
				class="field"
			/>
		</label>
		<p id="username-hint" class="text-[13px] text-muted" aria-live="polite">
			{#if free}
				<span class="text-success">✓ {m.signup.usernameFree}</span>
			{:else if free === false}
				<span class="text-danger">{m.signup.usernameTaken}</span>
			{:else}
				{m.signup.usernameHint}
			{/if}
		</p>
	</div>
	<div class="flex flex-col gap-1.5">
		<PasswordField
			label={m.signup.password}
			name="password"
			autocomplete="new-password"
			required
			minlength={8}
			aria-describedby="password-hint"
			bind:value={password}
		/>
		<p
			id="password-hint"
			class="text-[13px] {password.length >= 8 ? 'text-success' : 'text-muted'}"
		>
			{password.length >= 8 ? '✓ ' : ''}{m.signup.passwordHint}
		</p>
	</div>
	{#if shown}<p role="alert" class="text-sm text-danger">{shown}</p>{/if}
	<button type="submit" disabled={pending} class="mt-1 btn-accent">{m.signup.submit}</button>
</form>

<SocialButtons providers={data.socialProviders} {redirectTo} />

<p class="text-center text-sm text-muted">
	{m.signup.already}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
	<a href="{resolve('login')}{back}" class="font-semibold">{m.nav.signIn}</a>
</p>
