<script lang="ts">
	import { resolve } from '$app/paths';
	import ChallengeForm from '#lib/components/ChallengeForm.svelte';
	import ChallengeGoals from '#lib/components/ChallengeGoals.svelte';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { PageProps } from './$types';

	// The yearly challenge (#81), also on the stats page
	let { data, form }: PageProps = $props();
	const m = $derived(i18n.m);
</script>

<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="challenge-title">
	<h2 id="challenge-title" class="h2">{m.challenge.title(data.goals.year)}</h2>
	{#if data.challenge.length}
		<ChallengeGoals goals={data.challenge} />
	{:else}
		<p class="text-sm text-muted">{m.challenge.intro}</p>
	{/if}
	<ChallengeForm year={data.goals.year} goals={data.challenge} error={form?.challengeError} />
</section>
<p class="text-[13px] text-muted"><a href={resolve('stats')}>{m.nav.stats}</a></p>
