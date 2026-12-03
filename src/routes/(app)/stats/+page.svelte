<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ChallengeGoals from '#lib/components/ChallengeGoals.svelte';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import { toast } from '#lib/toast.svelte.ts';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { MEDIA_TYPES, type MediaType } from '#lib/labels.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();

	// Yearly challenge (#81): the form folds away once goals are saved
	let editing = $state(false);
	const year = $derived(data.challengeYear);
	const goalOf = (t: MediaType) => data.challenge.find((g) => g.type === t)?.goal;

	const bg: Record<MediaType, string> = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	};
	const tag = $derived(intlLocale[i18n.locale]);
	const nf = $derived(new Intl.NumberFormat(tag));
	const monthName = $derived(new Intl.DateTimeFormat(tag, { month: 'short', timeZone: 'UTC' }));
	const monthLong = $derived(
		new Intl.DateTimeFormat(tag, { month: 'long', year: 'numeric', timeZone: 'UTC' })
	);
	const toDate = (m: string) => new Date(`${m}-01T00:00:00Z`);

	const hours = (min: number) => nf.format(Math.round(min / 60));
	const totalMinutes = $derived(Object.values(data.minutes).reduce((a, b) => a + b, 0));
	const totalCompleted = $derived(Object.values(data.completed).reduce((a, b) => a + b, 0));
	const monthTotals = $derived(
		data.perMonth.map((p) => Object.values(p.counts).reduce((a, b) => a + b, 0))
	);
	const max = $derived(Math.max(1, ...monthTotals));
	const yearCompleted = $derived(monthTotals.reduce((a, b) => a + b, 0));
	const usedTypes = $derived(MEDIA_TYPES.filter((t) => data.perMonth.some((p) => p.counts[t] > 0)));

	const tiles = $derived([
		{
			value: `${hours(totalMinutes)} h`,
			label: m.stats.screen,
			hint: totalMinutes >= 1440 ? m.stats.days(nf.format(Math.round(totalMinutes / 1440))) : ''
		},
		{ value: nf.format(totalCompleted), label: m.stats.completed, hint: '' },
		{ value: nf.format(data.units.episode), label: m.stats.episodes, hint: '' },
		{
			value: nf.format(data.units.chapter),
			label: m.stats.chapters,
			hint: data.units.pages ? m.stats.pages(nf.format(data.units.pages)) : ''
		}
	]);
</script>

<svelte:head><title>{m.nav.stats} · Vulu</title></svelte:head>

<div class="flex flex-col gap-9">
	<div>
		<p class="eyebrow">{m.stats.since}</p>
		<h1 class="sr-only">{m.nav.stats}</h1>
	</div>

	<section class="flex flex-col gap-4 card p-5" aria-labelledby="challenge-title">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<h2 id="challenge-title" class="h2">{m.challenge.title(year)}</h2>
			{#if data.challengeYears.length > 1}
				<nav class="flex gap-2" aria-label={m.challenge.title(year)}>
					{#each data.challengeYears as y (y)}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
						<a
							href="{resolve('stats')}?defi={y}"
							class={y === year ? 'chip-on' : 'chip'}
							aria-current={y === year ? 'page' : undefined}
							data-sveltekit-noscroll>{y}</a
						>
					{/each}
				</nav>
			{/if}
		</div>
		{#if data.challenge.length}
			<ChallengeGoals goals={data.challenge} />
		{:else}
			<p class="text-sm text-muted">{m.challenge.intro}</p>
		{/if}
		{#if editing || !data.challenge.length}
			<form
				method="post"
				action="?/challenge"
				class="flex flex-col gap-3"
				use:enhance={() =>
					async ({ result, update }) => {
						await update({ reset: false });
						if (result.type === 'success') {
							editing = false;
							toast(m.challenge.saved);
						}
					}}
			>
				<input type="hidden" name="year" value={year} />
				<div class="grid grid-cols-2 gap-3 sm:grid-cols-5">
					{#each MEDIA_TYPES as t (`${year}-${t}`)}
						<label class="flex flex-col gap-1.5 text-[13px] text-muted">
							{m.typePlural[t]}
							<input
								name={t}
								type="number"
								inputmode="numeric"
								min="0"
								max="10000"
								step="1"
								value={goalOf(t) ?? ''}
								class="field tabular-nums"
							/>
						</label>
					{/each}
				</div>
				<p class="text-[13px] text-muted">{m.challenge.hint}</p>
				{#if form?.challengeError}<p role="alert" class="text-sm text-danger">
						{form.challengeError}
					</p>{/if}
				<div class="flex flex-wrap gap-3">
					<button class="btn-accent">{m.challenge.save}</button>
					{#if editing}<button type="button" class="btn-ghost" onclick={() => (editing = false)}
							>{m.common.cancel}</button
						>{/if}
				</div>
			</form>
		{:else}
			<div class="flex flex-wrap gap-3">
				<button type="button" class="btn-ghost" onclick={() => (editing = true)}
					>{m.challenge.change}</button
				>
				{#if page.data.user}<ShareButton
						title={m.challenge.title(year)}
						path={`/u/${page.data.user.username}?defi=${year}`}
					/>{/if}
			</div>
		{/if}
	</section>

	{#if !totalMinutes && !totalCompleted && !data.units.chapter && !data.units.pages}
		<p class="text-muted">
			{m.stats.empty}
		</p>
	{:else}
		<ul class="grid grid-cols-2 gap-4 lg:grid-cols-4">
			{#each tiles as t (t.label)}
				<li class="flex flex-col gap-1 card p-5">
					<span class="font-display text-[34px] leading-none font-extrabold tabular-nums"
						>{t.value}</span
					>
					<span class="text-sm text-muted">{t.label}</span>
					{#if t.hint}<span class="text-[13px] text-muted">{t.hint}</span>{/if}
				</li>
			{/each}
		</ul>

		<section class="flex flex-col gap-4 card p-5" aria-labelledby="months-title">
			<div class="flex flex-wrap items-baseline justify-between gap-2">
				<h2 id="months-title" class="h2">{m.stats.perMonth}</h2>
				<p class="text-sm text-muted">{m.stats.over12(nf.format(yearCompleted))}</p>
			</div>
			{#if usedTypes.length}
				<ul class="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted" aria-hidden="true">
					{#each usedTypes as t (t)}
						<li class="flex items-center gap-1.5">
							<span class="size-2.5 rounded-sm {bg[t]}"></span>{m.typePlural[t]}
						</li>
					{/each}
				</ul>
			{/if}
			<ol class="flex h-48 items-end gap-1.5 sm:gap-3">
				{#each data.perMonth as p, i (p.month)}
					{@const total = monthTotals[i]}
					{@const name = monthName.format(toDate(p.month)).replace('.', '')}
					{@const detail = usedTypes
						.filter((t) => p.counts[t])
						.map((t) => `${p.counts[t]} ${m.typePlural[t].toLowerCase()}`)
						.join(', ')}
					<li
						class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
						title={detail || undefined}
					>
						<span class="sr-only"
							>{m.stats.monthLine(monthLong.format(toDate(p.month)), total)}{detail
								? ` (${detail})`
								: ''}</span
						>
						{#if total}
							<span class="text-xs font-semibold tabular-nums" aria-hidden="true">{total}</span>
						{/if}
						<span
							class="flex w-full max-w-10 flex-col-reverse gap-px overflow-hidden rounded-md"
							style:height="{(total / max) * 100}%"
							aria-hidden="true"
						>
							{#each usedTypes as t (t)}
								{#if p.counts[t]}
									<span class="w-full {bg[t]}" style:flex-grow={p.counts[t]}></span>
								{/if}
							{/each}
						</span>
						<span class="text-xs text-muted" aria-hidden="true"
							><span class="sm:hidden">{name[0].toUpperCase()}</span><span class="hidden sm:inline"
								>{name}</span
							></span
						>
					</li>
				{/each}
			</ol>
		</section>

		<section class="flex flex-col gap-3" aria-labelledby="types-title">
			<h2 id="types-title" class="h2">{m.stats.byType}</h2>
			<table class="w-full text-sm">
				<thead class="text-left text-muted">
					<tr class="border-b border-line">
						<th class="py-2 font-medium">{m.stats.type}</th>
						<th class="py-2 text-right font-medium">{m.stats.done}</th>
						<th class="py-2 text-right font-medium">{m.stats.time}</th>
					</tr>
				</thead>
				<tbody>
					{#each MEDIA_TYPES as t (t)}
						<tr class="border-b border-line">
							<td class="py-2.5">
								<span class="mr-2 inline-block size-2.5 rounded-sm {bg[t]}"></span>{m.typePlural[t]}
							</td>
							<td class="py-2.5 text-right tabular-nums">{nf.format(data.completed[t])}</td>
							<td class="py-2.5 text-right text-muted tabular-nums"
								>{data.minutes[t] ? `${hours(data.minutes[t])} h` : '—'}</td
							>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
</div>
