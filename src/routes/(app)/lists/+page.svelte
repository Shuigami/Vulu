<script lang="ts">
	import { enhance } from '$app/forms';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import ListCard from '#lib/components/ListCard.svelte';
	import SignUpPrompt from '#lib/components/SignUpPrompt.svelte';
	import type { ComponentProps } from 'svelte';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.signedOut ? m.nav.lists : m.lists.mine} · Vulu</title>
	{#if data.signedOut}<meta name="description" content={m.prompt.listsText} />{/if}
</svelte:head>

{#snippet shelf(id: string, title: string, items: ComponentProps<typeof ListCard>['list'][])}
	{#if items.length}
		<section aria-labelledby={id} class="flex flex-col gap-2.5 sm:gap-4">
			<h2 {id} class="h2">{title}</h2>
			<ul class="grid [grid-template-columns:repeat(auto-fill,minmax(180px,1fr))] gap-x-5 gap-y-6">
				{#each items as list (list.id)}
					<li><ListCard {list} /></li>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#if data.signedOut}
	<!-- Signed out (#182): members' lists, and a prompt to make one's own -->
	<div class="flex flex-col gap-9">
		<h1 class="sr-only">{m.nav.lists}</h1>
		<SignUpPrompt title={m.prompt.lists} text={m.prompt.listsText} />
		{@render shelf('popular-lists', m.lists.popular, data.popular)}
		{@render shelf('recent-lists', m.lists.recent, data.recent)}
	</div>
{:else}
	<div class="flex flex-col gap-9">
		<h1 class="sr-only">{m.lists.mine}</h1>

		<form
			method="post"
			action="?/create"
			use:enhance
			class="group flex max-w-xl flex-col gap-3 card p-5 max-sm:p-4"
			aria-labelledby="new-list-title"
		>
			<h2 id="new-list-title" class="h2">{m.lists.new}</h2>
			<input
				name="name"
				required
				maxlength="80"
				placeholder={m.lists.namePlaceholder}
				aria-label={m.lists.name}
				class="field"
			/>
			<textarea
				name="description"
				maxlength="500"
				rows="2"
				placeholder={m.lists.descriptionPlaceholder}
				aria-label={m.lists.description}
				class="field py-2.5 max-sm:hidden max-sm:group-focus-within:block max-sm:group-has-[[name=name]:not(:placeholder-shown)]:block"
			></textarea>
			<!-- Phones (#177): the name and the button, the rest once the form is in use -->
			<label
				class="flex min-h-11 items-center gap-2.5 text-sm max-sm:hidden max-sm:group-focus-within:flex max-sm:group-has-[[name=name]:not(:placeholder-shown)]:flex"
			>
				<input type="checkbox" name="public" class="size-4 accent-accent" />
				{m.lists.public}
			</label>
			<div class="flex items-center gap-3">
				<button class="btn-ink">{m.lists.create}</button>
				{#if form?.error}<p role="alert" class="text-sm text-danger">{form.error}</p>{/if}
			</div>
		</form>

		{#if data.lists.length}
			<ul class="grid [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))] gap-x-5 gap-y-7">
				{#each data.lists as list (list.id)}
					<li><ListCard {list} /></li>
				{/each}
			</ul>
		{:else}
			<EmptyState kind="lists" title={m.empty.listsTitle} text={m.empty.listsText}>
				<button
					type="button"
					class="btn-accent"
					onclick={() => document.querySelector<HTMLInputElement>('input[name="name"]')?.focus()}
					>{m.empty.createList}</button
				>
			</EmptyState>
		{/if}
	</div>
{/if}
