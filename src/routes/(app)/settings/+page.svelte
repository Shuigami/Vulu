<script lang="ts">
	import { haptic, hapticSupport, HAPTICS_KEY, setHapticsEnabled } from '#lib/haptics.ts';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import LocalePicker from '#lib/components/LocalePicker.svelte';
	import {
		MEDIA_TYPES,
		RATING_SCALES,
		BOOK_UNITS,
		SPOILER_MODES,
		type MediaType
	} from '#lib/labels.ts';
	import type { PageProps } from './$types';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();
	let exportType = $state<MediaType | null>(null);
	let copied = $state<string | null>(null);
	// In the page's language: embeds send no cookie
	const widgetPath = $derived(
		`${resolve('/(app)/u/[username]/now.png', { username: data.username })}?lang=${i18n.locale}`
	);
	const widgetUrl = $derived(`${page.url.origin}${widgetPath}`);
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
	const options = ['public', 'private'] as const;

	// Web push on this device. iOS only offers it to the app added to the home screen.
	type PushState = 'loading' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on' | 'busy';
	let push = $state<PushState>('loading');
	let pushError = $state<string | null>(null);

	onMount(async () => {
		const ios =
			/iPad|iPhone|iPod/.test(navigator.userAgent) ||
			(navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
		const standalone =
			matchMedia('(display-mode: standalone)').matches ||
			(navigator as { standalone?: boolean }).standalone === true;
		if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
			push = ios && !standalone ? 'ios-install' : 'unsupported';
			return;
		}
		if (Notification.permission === 'denied') return void (push = 'denied');
		const registration = await navigator.serviceWorker.ready;
		push = (await registration.pushManager.getSubscription()) ? 'on' : 'off';
	});

	const fromBase64url = (text: string) =>
		Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

	async function enablePush() {
		pushError = null;
		push = 'busy';
		try {
			const permission = await Notification.requestPermission();
			if (permission !== 'granted') return void (push = permission === 'denied' ? 'denied' : 'off');
			const registration = await navigator.serviceWorker.ready;
			const subscription = await registration.pushManager.subscribe({
				userVisibleOnly: true,
				applicationServerKey: fromBase64url(data.notifications.vapidPublicKey!)
			});
			const res = await fetch(resolve('/(app)/settings/push'), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(subscription)
			});
			if (!res.ok) {
				await subscription.unsubscribe();
				throw new Error(String(res.status));
			}
			push = 'on';
			await invalidateAll();
		} catch {
			push = 'off';
			pushError = m.settings.pushFailed;
		}
	}

	async function disablePush() {
		pushError = null;
		push = 'busy';
		const registration = await navigator.serviceWorker.ready;
		const subscription = await registration.pushManager.getSubscription();
		if (subscription) {
			await fetch(resolve('/(app)/settings/push'), {
				method: 'DELETE',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ endpoint: subscription.endpoint })
			});
			await subscription.unsubscribe();
		}
		push = 'off';
		await invalidateAll();
	}

	// Haptics: a per-device choice, kept in localStorage (src/lib/haptics.ts)
	let haptics = $state(true);
	let support = $state<ReturnType<typeof hapticSupport> | null>(null);
	$effect(() => {
		support = hapticSupport();
		try {
			haptics = localStorage.getItem(HAPTICS_KEY) !== 'off';
		} catch {
			// Storage blocked: the default stays
		}
	});
	function toggleHaptics(on: boolean) {
		haptics = on;
		setHapticsEnabled(on);
		if (on) haptic('success');
	}

	// Theme: stored in the `theme` cookie (read by hooks.server.ts); "system" removes it
	const themes = ['system', 'light', 'dark'] as const;
	let theme = $derived(data.theme);
	function setTheme(value: typeof theme) {
		theme = value;
		const root = document.documentElement;
		if (value === 'system') {
			delete root.dataset.theme;
			document.cookie = 'theme=; path=/; max-age=0; samesite=lax';
		} else {
			root.dataset.theme = value;
			document.cookie = `theme=${value}; path=/; max-age=31536000; samesite=lax`;
		}
	}
</script>

<svelte:head><title>{m.nav.settings} · Vulu</title></svelte:head>

<div class="flex max-w-xl flex-col gap-7">
	<h1 class="sr-only">{m.nav.settings}</h1>
	<form
		method="post"
		action="?/profile"
		enctype="multipart/form-data"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
		class="flex flex-col gap-5 card p-5"
		aria-labelledby="profile-title"
	>
		<h2 id="profile-title" class="h2">{m.settings.profile}</h2>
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
			{#if form?.profileSaved}<p role="status" class="text-sm text-success">
					{m.common.saved}.
				</p>{/if}
		</div>
	</form>

	<form
		method="post"
		action="?/preferences"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
		class="flex flex-col gap-6 card p-5"
	>
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-2 h2">{m.settings.visibility}</legend>
			{#each options as o (o)}
				<label class="flex min-h-11 items-start gap-2.5 text-sm">
					<input
						type="radio"
						name="profileVisibility"
						value={o}
						checked={(data.profileVisibility === 'private' ? 'private' : 'public') === o}
						class="mt-0.5 size-4 accent-accent"
					/>
					<span
						><strong>{m.settings.visibilities[o].label}</strong><br /><span class="text-muted"
							>{m.settings.visibilities[o].help}</span
						></span
					>
				</label>
			{/each}
			<p class="text-[13px] text-muted">
				{m.settings.hideOne}
			</p>
		</fieldset>
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-2 h2">{m.settings.scale}</legend>
			{#each RATING_SCALES as s (s)}
				<label class="flex min-h-11 items-start gap-2.5 text-sm">
					<input
						type="radio"
						name="ratingScale"
						value={s}
						checked={data.ratingScale === s}
						class="mt-0.5 size-4 accent-accent"
					/>
					<span
						><strong>{m.settings.outOf(s)}</strong><br /><span class="text-muted"
							>{m.settings.scaleHelp[s]}</span
						></span
					>
				</label>
			{/each}
			<p class="text-[13px] text-muted">{m.settings.converted}</p>
		</fieldset>
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-2 h2">{m.settings.spoilers}</legend>
			{#each SPOILER_MODES as s (s)}
				<label class="flex min-h-11 items-start gap-2.5 text-sm">
					<input
						type="radio"
						name="spoilers"
						value={s}
						checked={data.spoilers === s}
						class="mt-0.5 size-4 accent-accent"
					/>
					<span
						><strong>{m.settings.spoilerModes[s].label}</strong><br /><span class="text-muted"
							>{m.settings.spoilerModes[s].help}</span
						></span
					>
				</label>
			{/each}
			<p class="text-[13px] text-muted">{m.settings.spoilersHelp}</p>
		</fieldset>
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-2 h2">{m.settings.bookUnit}</legend>
			{#each BOOK_UNITS as u (u)}
				<label class="flex min-h-11 items-start gap-2.5 text-sm">
					<input
						type="radio"
						name="bookUnit"
						value={u}
						checked={data.bookUnit === u}
						class="mt-0.5 size-4 accent-accent"
					/>
					<span
						><strong>{m.settings.bookUnits[u].label}</strong><br /><span class="text-muted"
							>{m.settings.bookUnits[u].help}</span
						></span
					>
				</label>
			{/each}
			<p class="text-[13px] text-muted">{m.settings.bookUnitHelp}</p>
		</fieldset>
		<div class="flex items-center gap-3">
			<button class="btn-ink">{m.common.save}</button>
			{#if form?.error}<p role="alert" class="text-sm text-danger">{form.error}</p>{/if}
			{#if form?.saved}<p role="status" class="text-sm text-success">{m.common.saved}.</p>{/if}
		</div>
	</form>

	<section class="flex flex-col gap-5 card p-5" aria-labelledby="notifications-title">
		<div class="flex flex-col gap-1">
			<h2 id="notifications-title" class="h2">{m.settings.notifications}</h2>
			<p class="text-sm text-muted">
				{m.settings.notificationsHelp}
			</p>
		</div>
		<form
			method="post"
			action="?/notifications"
			use:enhance={() =>
				({ update }) =>
					update({ reset: false })}
			class="flex flex-col gap-3"
		>
			<label class="flex min-h-11 items-start gap-2.5 text-sm">
				<input
					type="checkbox"
					name="releaseEmail"
					checked={data.notifications.releaseEmail}
					class="mt-0.5 size-4 accent-accent"
				/>
				<span
					><strong>{m.settings.byEmail}</strong><br /><span class="text-muted"
						>{m.settings.emailHelp(data.email)}</span
					></span
				>
			</label>
			<div class="flex items-center gap-3">
				<button class="btn-ink">{m.common.save}</button>
				{#if form?.notificationsSaved}<p role="status" class="text-sm text-success">
						{m.common.saved}.
					</p>{/if}
			</div>
		</form>

		{#if data.notifications.vapidPublicKey}
			<div class="flex flex-col gap-3 border-t border-line pt-5">
				<div class="text-sm">
					<strong>{m.settings.device}</strong><br />
					<span class="text-muted">
						{#if push === 'on'}
							{m.settings.pushOn}
						{:else if push === 'ios-install'}
							{m.settings.pushIos}
						{:else if push === 'unsupported'}
							{m.settings.pushUnsupported}
						{:else if push === 'denied'}
							{m.settings.pushDenied}
						{:else}
							{m.settings.pushOff}
						{/if}
					</span>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					{#if push === 'on'}
						<button type="button" class="btn-ghost" onclick={disablePush}
							>{m.settings.disable}</button
						>
						<form method="post" action="?/testPush" use:enhance>
							<button class="btn-ghost">{m.settings.test}</button>
						</form>
					{:else if push === 'off' || push === 'busy'}
						<button type="button" class="btn-ink" disabled={push === 'busy'} onclick={enablePush}
							>{m.settings.enable}</button
						>
					{/if}
					{#if pushError}<p role="alert" class="text-sm text-danger">{pushError}</p>{/if}
					{#if form?.pushTestSent}<p role="status" class="text-sm text-success">
							{m.settings.testSent}
						</p>{/if}
				</div>
				{#if data.notifications.devices > 0}
					<p class="text-[13px] text-muted">
						{m.settings.devices(data.notifications.devices)}
					</p>
				{/if}
			</div>
		{/if}
	</section>

	<section class="flex flex-col gap-3 card p-5" aria-labelledby="language-title">
		<h2 id="language-title" class="h2">{m.common.language}</h2>
		<LocalePicker names />
		<p class="text-[13px] text-muted">{m.settings.languageHelp}</p>
	</section>

	<section class="flex flex-col gap-3 card p-5" aria-labelledby="theme-title">
		<h2 id="theme-title" class="h2">{m.settings.appearance}</h2>
		<div class="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="theme-title">
			{#each themes as t (t)}
				<button
					type="button"
					role="radio"
					aria-checked={theme === t}
					class={theme === t ? 'chip-on' : 'chip'}
					onclick={() => setTheme(t)}>{m.settings.themes[t]}</button
				>
			{/each}
		</div>
		<p class="text-[13px] text-muted">
			{m.settings.systemHelp}
		</p>
		<label class="flex min-h-11 items-start gap-2.5 text-sm">
			<input
				type="checkbox"
				checked={haptics}
				onchange={(e) => toggleHaptics(e.currentTarget.checked)}
				class="mt-0.5 size-4 accent-accent"
			/>
			<span
				><strong>{m.settings.haptics}</strong><br /><span class="text-muted"
					>{m.settings.hapticsHelp}</span
				></span
			>
		</label>
		<div class="flex flex-wrap items-center gap-3">
			<button
				type="button"
				class="btn-ghost min-h-10 text-sm"
				disabled={!haptics || support === 'none' || support === 'ios-old'}
				onclick={() => haptic('success')}>{m.settings.try}</button
			>
			<p class="text-[13px] text-muted">
				{#if support === 'vibrate'}
					{m.settings.vibrate}
				{:else if support === 'ios'}
					{m.settings.ios}
				{:else if support === 'ios-old'}
					{m.settings.iosOld}
				{:else if support === 'none'}
					{m.settings.noHaptics}
				{/if}
			</p>
		</div>
	</section>

	<!-- "Now watching / reading" widget (#79) to embed elsewhere -->
	<section class="flex flex-col gap-3 card p-5" aria-labelledby="widget-title">
		<h2 id="widget-title" class="h2">{m.settings.widget}</h2>
		{#if data.profileVisibility === 'private'}
			<p class="text-sm text-muted">{m.settings.widgetPrivate}</p>
		{:else}
			<p class="text-sm text-muted">{m.settings.widgetHelp}</p>
			<img
				src={widgetPath}
				alt={m.settings.widget}
				width="600"
				height="176"
				class="h-auto w-full max-w-[600px] rounded-xl border border-line"
			/>
			{#each [{ label: m.settings.widgetUrl, text: widgetUrl }, { label: 'Markdown', text: `[![Vulu](${widgetUrl})](${page.url.origin}${resolve('/(app)/u/[username]', { username: data.username })})` }] as f (f.label)}
				<label class="flex flex-col gap-1.5 text-sm">
					{f.label}
					<span class="flex gap-2">
						<input readonly value={f.text} class="field min-w-0 flex-1 font-mono text-[13px]" />
						<button
							type="button"
							class="btn-ghost text-sm"
							onclick={async () => {
								await navigator.clipboard.writeText(f.text);
								copied = f.label;
								setTimeout(() => (copied = null), 2000);
							}}>{copied === f.label ? m.integrations.copied : m.integrations.copy}</button
						>
					</span>
				</label>
			{/each}
		{/if}
	</section>

	<section class="flex flex-col gap-3 card p-5" aria-labelledby="export-title">
		<h2 id="export-title" class="h2">{m.settings.export}</h2>
		<p class="text-sm text-muted">
			{m.settings.exportHelp}
		</p>
		<div class="flex flex-wrap gap-2" role="radiogroup" aria-label={m.settings.exportTypes}>
			{#each [null, ...MEDIA_TYPES] as t (t)}
				<button
					type="button"
					role="radio"
					aria-checked={exportType === t}
					class={exportType === t ? 'chip-on' : 'chip'}
					onclick={() => (exportType = t)}>{t ? m.typePlural[t] : m.quickAdd.all}</button
				>
			{/each}
		</div>
		<div class="flex flex-wrap gap-3">
			{#each ['json', 'csv'] as format (format)}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- query on a resolved path -->
				<a
					class="btn-ink no-underline"
					href="{resolve('/(app)/settings/export.[format]', { format })}{exportType
						? `?type=${exportType}`
						: ''}"
					download>{format.toUpperCase()}</a
				>
			{/each}
		</div>
	</section>
</div>
