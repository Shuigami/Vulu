<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import { authErrorMessage } from '#lib/auth-errors.ts';
	import { done, toastError } from '#lib/toast.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { PageProps } from './$types';

	// Account (#186): e-mail, password, linked providers, open sessions, deletion
	let { data, form }: PageProps = $props();
	const m = $derived(i18n.m);
	const labels = { google: 'Google', github: 'GitHub' } as const;
	let confirm = $state('');

	/** Failures as a toast (the code translated), success with the haptic. */
	const quietly =
		() =>
		async ({
			result,
			update
		}: {
			result: { type: string; data?: Record<string, unknown> };
			update: (o?: { reset?: boolean }) => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') done();
			else if (result.type === 'failure') {
				const code = result.data?.linkError;
				toastError(authErrorMessage(typeof code === 'string' ? code : null, m));
			}
		};

	function link(provider: 'google' | 'github') {
		return authClient.linkSocial({
			provider,
			callbackURL: resolve('settings/account'),
			errorCallbackURL: resolve('settings/account')
		});
	}

	async function signOut() {
		await authClient.signOut();
		await invalidateAll();
		await goto(resolve(''));
	}
</script>

<section class="flex flex-col gap-1 card p-5 max-sm:p-4" aria-labelledby="email-title">
	<h2 id="email-title" class="h2">{m.settings.email}</h2>
	<p class="text-sm font-semibold break-all">{data.email}</p>
	<p class="text-[13px] text-muted">{m.settings.emailUsed}</p>
</section>

<section class="flex flex-col gap-3 card p-5 max-sm:p-4" aria-labelledby="password-title">
	<h2 id="password-title" class="h2">{m.settings.password}</h2>
	{#if !data.hasPassword}<p class="text-sm text-muted">{m.settings.noPassword}</p>{/if}
	<form
		method="post"
		action="?/password"
		class="flex flex-col gap-3"
		use:enhance={() =>
			async ({ result, update }) => {
				await update({ reset: result.type === 'success' });
				if (result.type === 'success') done();
			}}
	>
		<!-- For password managers: the account these passwords belong to -->
		<input type="hidden" name="username" autocomplete="username" value={data.email} />
		{#if data.hasPassword}
			<label class="flex flex-col gap-1.5 text-sm">
				<span class="font-semibold">{m.settings.currentPassword}</span>
				<input
					name="currentPassword"
					type="password"
					required
					autocomplete="current-password"
					class="field"
				/>
			</label>
		{/if}
		<label class="flex flex-col gap-1.5 text-sm">
			<span class="font-semibold">{m.settings.newPassword}</span>
			<input
				name="newPassword"
				type="password"
				required
				minlength="8"
				autocomplete="new-password"
				class="field"
			/>
		</label>
		{#if form?.passwordError}<p role="alert" class="text-sm text-danger">
				{authErrorMessage(form.passwordError, m)}
			</p>{/if}
		{#if form?.passwordSaved}<p role="status" class="text-sm text-success">
				{data.hasPassword ? m.settings.passwordChanged : m.settings.passwordSet}
			</p>{/if}
		<button class="btn-ink self-start"
			>{data.hasPassword ? m.settings.changePassword : m.settings.setPassword}</button
		>
	</form>
</section>

{#if data.providers.length}
	<section class="flex flex-col gap-2 card p-5 max-sm:p-4" aria-labelledby="connected-title">
		<div class="flex flex-col gap-1">
			<h2 id="connected-title" class="h2">{m.settings.connected}</h2>
			<p class="text-sm text-muted">{m.settings.connectedHelp}</p>
		</div>
		<ul class="flex flex-col divide-y divide-line">
			{#each data.providers as p (p)}
				{@const linked = data.linked.find((a) => a.providerId === p)}
				<li class="flex min-h-12 items-center gap-3 py-2 text-sm">
					<span class="flex flex-1 flex-col">
						<strong>{labels[p]}</strong>
						<span class="text-[13px] text-muted"
							>{linked ? m.settings.linked : m.settings.notLinked}</span
						>
					</span>
					{#if linked}
						<form method="post" action="?/unlink" use:enhance={quietly}>
							<input type="hidden" name="accountId" value={linked.id} />
							<button class="btn-ghost min-h-10 text-sm">{m.settings.unlink}</button>
						</form>
					{:else}
						<button type="button" class="btn-ghost min-h-10 text-sm" onclick={() => link(p)}
							>{m.settings.link}</button
						>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="flex flex-col gap-2 card p-5 max-sm:p-4" aria-labelledby="sessions-title">
	<h2 id="sessions-title" class="h2">{m.settings.sessions}</h2>
	<ul class="flex flex-col divide-y divide-line">
		{#each data.sessions as s (s.id)}
			<li class="flex min-h-12 flex-col justify-center py-2 text-sm">
				<strong>{s.device ?? m.settings.unknownDevice}</strong>
				<span class="text-[13px] text-muted"
					>{s.current ? m.settings.thisDevice : m.settings.lastSeen(s.when)}</span
				>
			</li>
		{/each}
	</ul>
	<div class="flex flex-wrap gap-2 pt-1">
		{#if data.sessions.length > 1}
			<form method="post" action="?/signOutOthers" use:enhance={quietly}>
				<button class="btn-ghost text-sm">{m.settings.signOutOthers}</button>
			</form>
		{/if}
		<button type="button" class="btn-ghost text-sm" onclick={signOut}>{m.nav.signOut}</button>
	</div>
</section>

<section
	class="flex flex-col gap-3 card border-danger/40 p-5 max-sm:p-4"
	aria-labelledby="delete-title"
>
	<h2 id="delete-title" class="h2">{m.settings.deleteAccount}</h2>
	<p class="text-sm text-muted">{m.settings.deleteHelp}</p>
	<a href={resolve('settings/data')} class="self-start text-sm">{m.settings.exportFirst}</a>
	<form method="post" action="?/deleteAccount" class="flex flex-col gap-3" use:enhance>
		<label class="flex flex-col gap-1.5 text-sm">
			<span class="font-semibold">{m.settings.deleteConfirm(data.username)}</span>
			<input
				name="confirm"
				bind:value={confirm}
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				class="field"
			/>
		</label>
		{#if form?.deleteError}<p role="alert" class="text-sm text-danger">
				{m.settings.deleteMismatch}
			</p>{/if}
		<button
			class="btn self-start border border-danger text-danger disabled:opacity-50"
			disabled={confirm !== data.username}>{m.settings.deleteForGood}</button
		>
	</form>
</section>
