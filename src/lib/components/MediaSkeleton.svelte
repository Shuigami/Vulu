<script lang="ts">
	import { blankOnError } from '#lib/img.ts';
	import Poster from '#lib/components/Poster.svelte';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import type { MediaType } from '#lib/labels.ts';
	import type { Peek } from '#lib/browse.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	// `work`: what is already known of the work (swiping, #97), shown instead of the shimmer.
	// `backdropUrl` undefined means not known yet (a backdrop is assumed), null means none.
	let { work, bar = true }: { work?: Peek; bar?: boolean } = $props();
	const backdrop = $derived(work?.backdropUrl !== null);
</script>

<!-- Placeholder of the media page, shown while a work loads or is imported from its provider,
     and beside the page while swiping to the next work. It repeats the page's own containers and
     classes (src/routes/(app)/media/[id]/+page.svelte) for a work not yet in the library, so
     nothing moves when it is replaced. Line boxes use the page's line heights. The bar is
     simulated: it slows down towards 90 %. -->
{#if bar}
	<div class="fixed inset-x-0 top-0 z-50 h-1" aria-hidden="true">
		<div class="loading-bar h-full bg-accent"></div>
	</div>
	<p class="sr-only" role="status">{m.browse.loading}</p>
{/if}

<div class="flex flex-col gap-6 sm:gap-10" aria-hidden="true">
	<div class="flex flex-col">
		{#if backdrop}
			<!-- Edge to edge and up under the header, faded at both ends (`backdrop-fade`), like the page's -->
			<div
				class="relative overflow-hidden max-sm:-mx-4 max-sm:-mt-[calc(var(--header-h,69px)+2.5rem)] sm:mx-[calc(50%-50vw)] sm:-mt-[calc(var(--header-h,73px)+3rem)]"
			>
				{#if work?.backdropUrl}
					<img
						src={work.backdropUrl}
						alt=""
						referrerpolicy="no-referrer"
						use:blankOnError
						class="h-[calc(13rem+var(--header-h,69px))] w-full bg-surface-2 backdrop-fade object-cover sm:h-[calc(24rem+var(--header-h,73px))] lg:h-[calc(28rem+var(--header-h,73px))]"
					/>
				{:else}
					<div
						class="h-[calc(13rem+var(--header-h,69px))] w-full shimmer backdrop-fade sm:h-[calc(24rem+var(--header-h,73px))] lg:h-[calc(28rem+var(--header-h,73px))]"
					></div>
				{/if}
			</div>
		{/if}
		<!-- Phones: the tags on their own line, above the poster -->
		<div class="flex gap-2 sm:hidden {backdrop ? 'mt-2' : ''} mb-2.5">
			{#if work}<TypeTag type={work.type as MediaType} />{:else}<div
					class="h-5 w-14 shimmer rounded-md"
				></div>{/if}
		</div>
		<section
			class="relative flex items-start gap-x-4 gap-y-6 sm:flex-wrap sm:gap-x-10 {backdrop
				? 'sm:-mt-44'
				: ''}"
		>
			<div class="w-28 shrink-0 sm:w-60 sm:self-end {backdrop ? 'sm:ml-8' : ''}">
				{#if work}
					<Poster
						src={work.posterUrl}
						title={work.title}
						type={work.type as MediaType}
						class="w-full rounded-xl sm:rounded-2xl {backdrop
							? 'border-4 border-bg shadow-xl'
							: ''}"
					/>
				{:else}
					<div
						data-poster-skeleton
						class="aspect-[2/3] w-full shimmer rounded-xl sm:rounded-2xl {backdrop
							? 'border-4 border-bg shadow-xl'
							: ''}"
					></div>
				{/if}
			</div>
			<div
				class="flex min-w-0 flex-1 flex-col gap-2.5 sm:flex-[1_1_420px] sm:gap-3.5 {backdrop
					? 'md:pt-48'
					: ''}"
			>
				{#if work}
					<div class="flex flex-wrap items-center gap-2 max-sm:hidden">
						<TypeTag type={work.type as MediaType} />
					</div>
					<p
						class="font-display leading-[1.05] font-extrabold tracking-tight text-pretty {work.title
							.length > 28
							? 'text-[22px] sm:text-[40px] lg:text-[46px]'
							: 'text-[26px] sm:text-[48px] lg:text-[56px]'}"
					>
						{work.title}
					</p>
				{:else}
					<div class="flex gap-2 max-sm:hidden">
						<div class="h-5 w-14 shimmer rounded-md"></div>
						<div class="h-5 w-28 shimmer rounded-md"></div>
					</div>
					<!-- Title: two lines of 26 px on phones, one line of 48 / 56 px above -->
					<div class="flex flex-col gap-1 sm:gap-0">
						<div class="h-[27px] w-11/12 shimmer rounded-lg sm:h-[50px] sm:w-3/5 lg:h-[59px]"></div>
						<div class="h-6 w-1/2 shimmer rounded-lg sm:hidden"></div>
					</div>
				{/if}
				<!-- Under the title: facts, genres and the add buttons, the ratings card beside them -->
				<div class="flex items-start gap-8">
					<div class="flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-3.5">
						{#if work?.line}
							<p class="truncate text-muted">{work.line}</p>
						{:else}
							<div class="h-[23px] w-4/5 shimmer rounded sm:w-1/2"></div>
						{/if}
						<div class="flex gap-1.5">
							{#each [64, 60, 72] as w (w)}
								<div class="h-[30px] shimmer rounded-full" style:width="{w}px"></div>
							{/each}
						</div>
						<!-- Phones: the add bar is fixed at the bottom of the real page -->
						<div class="flex gap-2 pt-1 max-md:hidden">
							{#each [112, 104, 116] as w (w)}
								<div class="h-11 shimmer rounded-xl" style:width="{w}px"></div>
							{/each}
						</div>
					</div>
					<div class="h-[124px] w-64 shrink-0 card max-lg:hidden"></div>
				</div>
			</div>
		</section>
	</div>

	<div class="flex flex-wrap items-start gap-x-12 gap-y-10">
		<div class="flex min-w-0 flex-[999_1_560px] flex-col gap-10">
			<div class="flex flex-col gap-3">
				<div class="h-[33px] w-32 shimmer rounded-lg"></div>
				<div class="flex max-w-[64ch] flex-col gap-2">
					{#each [100, 96, 98, 90, 60] as w (w)}
						<div class="h-[14.5px] shimmer rounded" style:width="{w}%"></div>
					{/each}
				</div>
			</div>
		</div>
		<div class="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5">
			<div class="h-[33px] w-36 shimmer rounded-lg"></div>
			<div class="h-14 card"></div>
		</div>
	</div>
</div>

<style>
	.loading-bar {
		animation: loading 8s cubic-bezier(0.1, 0.7, 0.3, 1) forwards;
	}
	@keyframes loading {
		from {
			width: 0;
		}
		to {
			width: 90%;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.loading-bar {
			animation: none;
			width: 90%;
			opacity: 0.6;
		}
	}
</style>
