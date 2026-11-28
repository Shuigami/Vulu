<script lang="ts">
	import { authClient } from '#lib/auth-client.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	type Provider = 'google' | 'github';
	let { providers, redirectTo }: { providers: readonly Provider[]; redirectTo: string } = $props();

	const labels: Record<Provider, string> = { google: 'Google', github: 'GitHub' };

	function signIn(provider: Provider) {
		// Errors (e.g. a refused sign-in) come back as ?error=… on the login page.
		return authClient.signIn.social({
			provider,
			callbackURL: redirectTo,
			errorCallbackURL: '/login'
		});
	}
</script>

{#if providers.length > 0}
	<div class="flex flex-col gap-2.5">
		<p class="flex items-center gap-3 text-[13px] text-muted">
			<span class="h-px flex-1 bg-line"></span>{m.common.or}<span class="h-px flex-1 bg-line"
			></span>
		</p>
		{#each providers as provider (provider)}
			<button
				type="button"
				class="btn border border-line text-ink hover:border-muted"
				onclick={() => signIn(provider)}
			>
				{m.social.continueWith(labels[provider])}
			</button>
		{/each}
	</div>
{/if}
