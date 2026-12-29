<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { done } from '#lib/toast.svelte.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { autosave } from '../autosave';
	import { SOCIAL_KINDS } from '#lib/social-kinds.ts';
	import ChoiceGroup from '../ChoiceGroup.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const m = $derived(i18n.m);
	let releaseEmail = $derived(data.notifications.releaseEmail);
	let off = $derived(data.socialOff);

	let copied = $state(false);
	async function copyCalendar() {
		try {
			await navigator.clipboard.writeText(data.calendarUrl!);
			copied = true;
			done();
			setTimeout(() => (copied = false), 2500);
		} catch {
			// Refused: the field above selects itself, to copy by hand
			document.querySelector<HTMLInputElement>('#calendar input[readonly]')?.focus();
		}
	}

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
</script>

<section class="flex flex-col gap-4 card p-5 max-sm:p-4" aria-labelledby="notifications-title">
	<div class="flex flex-col gap-1">
		<h2 id="notifications-title" class="h2">{m.settings.notifications}</h2>
		<p class="text-sm text-muted">{m.settings.notificationsHelp}</p>
	</div>
	<form
		method="post"
		action="?/email"
		use:enhance={autosave(
			() => (releaseEmail = !releaseEmail),
			() => m.settings.notSaved
		)}
	>
		<label class="flex min-h-11 items-start gap-3 text-sm">
			<input
				type="checkbox"
				name="releaseEmail"
				checked={releaseEmail}
				onchange={(e) => {
					releaseEmail = e.currentTarget.checked;
					e.currentTarget.form?.requestSubmit();
				}}
				class="mt-0.5 size-4 shrink-0 accent-accent"
			/>
			<span class="flex flex-col gap-0.5"
				><strong>{m.settings.byEmail}</strong><span class="text-muted"
					>{m.settings.emailHelp(data.email)}</span
				></span
			>
		</label>
		<noscript><button class="mt-3 btn-ink">{m.common.save}</button></noscript>
	</form>
	{#if data.notifications.vapidPublicKey}
		<div class="border-t border-line pt-4">
			<ChoiceGroup
				name="releaseTiming"
				action="?/timing"
				legend={m.settings.timing}
				value={data.notifications.releaseTiming}
				options={(['morning', 'release'] as const).map((t) => ({
					value: t,
					label: m.settings.timings[t]
				}))}
				note={m.settings.timingHelp}
			/>
		</div>
		<div class="flex flex-col gap-3 border-t border-line pt-4">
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
					<button type="button" class="btn-ghost" onclick={disablePush}>{m.settings.disable}</button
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
		</div>
	{/if}
</section>

<section class="flex flex-col gap-2 card p-5 max-sm:p-4" aria-labelledby="social-title">
	<h2 id="social-title" class="h2">{m.bell.settings}</h2>
	<p class="text-sm text-muted">{m.bell.settingsHelp}</p>
	<form
		method="post"
		action="?/social"
		use:enhance={autosave(
			() => (off = data.socialOff),
			() => m.settings.notSaved
		)}
	>
		{#each SOCIAL_KINDS as kind (kind)}
			<label class="flex min-h-11 items-center gap-3 text-sm font-semibold">
				<input
					type="checkbox"
					name="kind"
					value={kind}
					checked={!off.includes(kind)}
					onchange={(e) => {
						off = e.currentTarget.checked ? off.filter((k) => k !== kind) : [...off, kind];
						e.currentTarget.form?.requestSubmit();
					}}
					class="size-4 shrink-0 accent-accent"
				/>{m.bell.kinds[kind]}
			</label>
		{/each}
		<noscript><button class="mt-3 btn-ink">{m.common.save}</button></noscript>
	</form>
</section>

<section
	id="calendar"
	class="flex scroll-mt-4 flex-col gap-3 card p-5 max-sm:p-4"
	aria-labelledby="calendar-title"
>
	<div class="flex flex-col gap-1">
		<h2 id="calendar-title" class="h2">{m.ical.title}</h2>
		<p class="text-sm text-muted">{m.ical.help}</p>
	</div>
	{#if data.calendarUrl}
		<input
			readonly
			value={data.calendarUrl}
			aria-label={m.ical.address}
			onfocus={(e) => e.currentTarget.select()}
			class="field text-sm"
		/>
		<div class="flex flex-wrap gap-2">
			<button type="button" class="btn-ink" onclick={copyCalendar}
				>{copied ? m.ical.copied : m.ical.copy}</button
			>
			<!-- webcal: opens the device's own calendar app, which asks to subscribe -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -- external addresses -->
			<a class="btn-ghost" href={data.calendarUrl.replace(/^https?:/, 'webcal:')}>{m.ical.open}</a>
			<a
				class="btn-ghost"
				rel="external noreferrer"
				target="_blank"
				href="https://calendar.google.com/calendar/r?cid={encodeURIComponent(
					data.calendarUrl.replace(/^https?:/, 'webcal:')
				)}">{m.ical.google}</a
			>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>
		<p class="text-[13px] text-muted">{m.ical.secret}</p>
		<div class="flex flex-wrap gap-2 border-t border-line pt-3">
			<form method="post" action="?/calendar" use:enhance>
				<input type="hidden" name="on" value="true" />
				<button class="btn-ghost text-sm">{m.ical.renew}</button>
			</form>
			<form method="post" action="?/calendar" use:enhance>
				<input type="hidden" name="on" value="false" />
				<button class="btn-ghost text-sm text-danger">{m.ical.remove}</button>
			</form>
		</div>
	{:else}
		<form method="post" action="?/calendar" use:enhance>
			<input type="hidden" name="on" value="true" />
			<button class="btn-ink">{m.ical.create}</button>
		</form>
	{/if}
</section>

{#if data.devices.length}
	<section class="flex flex-col gap-2 card p-5 max-sm:p-4" aria-labelledby="devices-title">
		<h2 id="devices-title" class="h2">{m.settings.devicesTitle}</h2>
		<ul class="flex flex-col divide-y divide-line">
			{#each data.devices as d (d.id)}
				<li class="flex min-h-12 items-center gap-3 py-2 text-sm">
					<span class="flex min-w-0 flex-1 flex-col">
						<strong>{m.settings.pushServices[d.service ?? 'other']}</strong>
						<span class="text-[13px] text-muted">{m.settings.addedOn(d.added)}</span>
					</span>
					<form
						method="post"
						action="?/removeDevice"
						use:enhance={() =>
							async ({ result, update }) => {
								await update();
								if (result.type === 'success') done();
							}}
					>
						<input type="hidden" name="id" value={d.id} />
						<button class="btn-ghost min-h-10 text-sm">{m.lists.remove}</button>
					</form>
				</li>
			{/each}
		</ul>
	</section>
{/if}
