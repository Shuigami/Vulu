<script lang="ts">
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import ChoiceGroup from '../ChoiceGroup.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const m = $derived(i18n.m);
</script>

<div class="card p-5 max-sm:p-4">
	<ChoiceGroup
		name="profileVisibility"
		legend={m.settings.visibility}
		value={data.profileVisibility === 'private' ? 'private' : 'public'}
		options={(['public', 'private'] as const).map((v) => ({
			value: v,
			label: m.settings.visibilities[v].label,
			help: m.settings.visibilities[v].help
		}))}
		note={m.settings.hideOne}
	/>
</div>
<p class="text-[13px] text-muted">
	<a href={resolve('privacy')}>{m.nav.sources}</a>
</p>
