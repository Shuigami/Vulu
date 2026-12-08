<script lang="ts">
	import { announce, bursts } from '#lib/celebrate.svelte.ts';

	// One burst: a ring and 14 sparks flying out, in the work's type colour (else the accent)
	const SPARKS = Array.from({ length: 14 }, (_, i) => {
		const angle = (i / 14) * 2 * Math.PI + (i % 2 ? 0.2 : 0);
		const distance = i % 2 ? 46 : 70;
		return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, size: i % 3 ? 7 : 10 };
	});
</script>

<div aria-hidden="true" class="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
	{#each bursts as b (b.id)}
		<div
			class="burst absolute"
			style:left="{b.x}px"
			style:top="{b.y}px"
			style:--burst={b.type ? `var(--color-${b.type})` : 'var(--color-accent)'}
		>
			<span class="ring"></span>
			{#each SPARKS as s, i (i)}
				<span
					class="spark"
					style:--dx="{s.dx}px"
					style:--dy="{s.dy}px"
					style:width="{s.size}px"
					style:height="{s.size}px"
				></span>
			{/each}
		</div>
	{/each}
</div>
<p aria-live="polite" class="sr-only">{announce.text}</p>

<style>
	.burst > span {
		position: absolute;
		left: 0;
		top: 0;
		border-radius: 9999px;
		translate: -50% -50%;
	}
	.ring {
		width: 24px;
		height: 24px;
		border: 3px solid var(--burst);
		animation: ring 600ms cubic-bezier(0.2, 0.7, 0.3, 1) forwards;
	}
	.spark {
		background: var(--burst);
		animation: spark 900ms cubic-bezier(0.15, 0.8, 0.3, 1) forwards;
	}
	.spark:nth-child(odd) {
		background: var(--color-accent);
	}
	@keyframes ring {
		from {
			scale: 0.4;
			opacity: 1;
		}
		to {
			scale: 4.5;
			opacity: 0;
		}
	}
	@keyframes spark {
		0% {
			transform: translate(0, 0) scale(1);
			opacity: 1;
		}
		70% {
			opacity: 1;
		}
		100% {
			transform: translate(var(--dx), var(--dy)) scale(0.3);
			opacity: 0;
		}
	}
</style>
