<script lang="ts">
	import { enhance } from '$app/forms';
	import Avatar from '#lib/components/Avatar.svelte';
	import { done } from '#lib/toast.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const m = $derived(i18n.m);
	let preview = $state<string | null>(null);
	$effect(() => {
		// A saved profile reloads data: drop the local preview
		void data.avatarUrl;
		preview = null;
	});

	/** Crops the picked image to a 256 px square in the browser, so the upload stays small. */
	async function pickAvatar(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		const file = input.files?.[0];
		if (!file) return;
		const bitmap = await createImageBitmap(file);
		const side = Math.min(bitmap.width, bitmap.height);
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 256;
		const ctx = canvas.getContext('2d')!;
		// JPEG has no transparency: a transparent PNG gets a white background, not black
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, 256, 256);
		ctx.drawImage(
			bitmap,
			(bitmap.width - side) / 2,
			(bitmap.height - side) / 2,
			side,
			side,
			0,
			0,
			256,
			256
		);
		// JPEG, not WebP: share cards (resvg) cannot draw WebP avatars
		const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
		if (!blob) return;
		const files = new DataTransfer();
		files.items.add(new File([blob], 'avatar', { type: blob.type }));
		input.files = files.files;
		preview = URL.createObjectURL(blob);
	}
</script>

<form
	method="post"
	action="?/profile"
	enctype="multipart/form-data"
	use:enhance={() =>
		async ({ result, update }) => {
			await update({ reset: false });
			if (result.type === 'success') done();
		}}
	class="flex flex-col gap-5 card p-5 max-sm:p-4"
	aria-label={m.settings.profile}
>
	<div class="flex items-center gap-4">
		<Avatar
			src={preview ?? data.avatarUrl}
			name={data.displayName || data.user!.username}
			class="size-20 text-3xl"
		/>
		<div class="flex flex-wrap gap-2">
			<label class="btn-ghost cursor-pointer focus-within:outline-2 focus-within:outline-accent">
				{m.settings.photo}
				<input
					type="file"
					name="avatar"
					accept="image/png,image/jpeg,image/webp"
					class="sr-only"
					onchange={pickAvatar}
				/>
			</label>
			{#if data.avatarUrl && !preview}
				<button class="btn-ghost" formaction="?/removeAvatar">{m.lists.remove}</button>
			{/if}
		</div>
	</div>
	<label class="flex flex-col gap-1.5 text-sm">
		<span class="font-semibold">{m.settings.displayName}</span>
		<input
			name="displayName"
			value={data.displayName ?? ''}
			maxlength="50"
			placeholder={data.user!.username}
			class="h-11 rounded-xl border border-line bg-surface px-3.5 text-ink outline-none focus:border-accent"
		/>
		<span class="text-[13px] text-muted">{m.settings.handle(data.user!.username)}</span>
	</label>
	<div class="flex items-center gap-3">
		<button class="btn-ink">{m.common.save}</button>
		{#if form?.profileError}<p role="alert" class="text-sm text-danger">
				{form.profileError}
			</p>{/if}
	</div>
</form>
