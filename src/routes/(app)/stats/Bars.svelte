<script lang="ts">
	// Vertical bars, each a stack of series (media types, or a single one). Divs, no chart library.
	type Bar = { key: string; label: string; title: string; values: Record<string, number> };
	let {
		bars,
		series,
		format = String,
		height = 'h-44'
	}: {
		bars: Bar[];
		series: { key: string; class: string; label?: string }[];
		format?: (n: number) => string;
		height?: string;
	} = $props();

	const totals = $derived(
		bars.map((b) => series.reduce((sum, s) => sum + (b.values[s.key] ?? 0), 0))
	);
	const max = $derived(Math.max(1, ...totals));
	// Many bars (53 weeks, 24 hours): one label out of `step`, half as many on phones
	const step = $derived(Math.ceil(bars.length / 12));
	const phoneStep = $derived(bars.length > 12 ? Math.ceil(bars.length / 6) : step);
	const detail = (b: Bar) =>
		series.length > 1
			? series
					.filter((s) => b.values[s.key])
					.map((s) => `${s.label}: ${format(b.values[s.key])}`)
					.join(', ')
			: '';
</script>

<ol class="flex {height} items-end {bars.length > 20 ? 'gap-px sm:gap-0.5' : 'gap-1 sm:gap-2'}">
	{#each bars as b, i (b.key)}
		{@const total = totals[i]}
		{@const more = detail(b)}
		<li
			class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
			title="{b.title} · {format(total)}{more ? ` (${more})` : ''}"
		>
			<span class="sr-only">{b.title}: {format(total)}{more ? ` (${more})` : ''}</span>
			<span
				class="flex w-full max-w-10 flex-col-reverse gap-px overflow-hidden rounded-[3px] {total
					? ''
					: 'bg-surface-2'}"
				style:height={total ? `${(total / max) * 100}%` : '2px'}
				aria-hidden="true"
			>
				{#each series as s (s.key)}
					{#if b.values[s.key]}<span class="w-full {s.class}" style:flex-grow={b.values[s.key]}
						></span>{/if}
				{/each}
			</span>
			<span class="h-4 text-[11px] whitespace-nowrap text-muted" aria-hidden="true"
				>{#if i % phoneStep === 0}<span class="sm:hidden">{b.label}</span
					>{/if}{#if i % step === 0}<span class="max-sm:hidden">{b.label}</span>{/if}</span
			>
		</li>
	{/each}
</ol>
