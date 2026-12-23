<script lang="ts">
	// Scans the bar code of a paper book and opens it, on the edition in hand. Decoded here
	// (`ean13.ts`, iOS has no BarcodeDetector); typing the ISBN works without a camera.
	import { deserialize } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { isbn13 } from '#lib/book-titles.ts';
	import { readEan13 } from '#lib/ean13.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { scanUi } from '#lib/search-ui.svelte.ts';
	import { sheetdrag } from '#lib/sheet.ts';
	import { done, postAction } from '#lib/toast.svelte.ts';

	const m = $derived(i18n.m);

	let dialog = $state<HTMLDialogElement>();
	let video = $state<HTMLVideoElement>();
	let camera = $state<'starting' | 'on' | 'none'>('starting');
	let looking = $state<string | null>(null);
	let message = $state('');
	let typed = $state('');
	let closed = false;

	$effect(() => {
		dialog?.showModal();
		let stream: MediaStream | undefined;
		let timer: ReturnType<typeof setInterval> | undefined;
		start().catch(() => (camera = 'none'));
		return () => {
			closed = true;
			clearInterval(timer);
			stream?.getTracks().forEach((t) => t.stop());
		};

		async function start() {
			stream = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
			});
			if (closed || !video) return stream.getTracks().forEach((t) => t.stop());
			video.srcObject = stream;
			await video.play();
			camera = 'on';
			const canvas = document.createElement('canvas');
			const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
			let last = '';
			timer = setInterval(() => {
				if (looking || !video?.videoWidth) return;
				const code = read(video, canvas, ctx);
				// Read twice the same: a misread digit seldom passes the check, never twice alike
				if (code && code === last) found(code);
				if (code) last = code;
			}, 120);
		}
	});

	/** Lines across the middle of the picture, where the frame is; the code may be held upright. */
	function read(v: HTMLVideoElement, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
		const w = Math.min(1280, v.videoWidth);
		const h = Math.round((v.videoHeight * w) / v.videoWidth);
		if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
		ctx.drawImage(v, 0, 0, w, h);
		const { data } = ctx.getImageData(0, 0, w, h);
		const grey = (x: number, y: number) => {
			const i = (y * w + x) * 4;
			return (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
		};
		for (const at of [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65]) {
			const [y, x] = [Math.round(h * at), Math.round(w * at)];
			// Three neighbouring lines averaged: less noise
			const code =
				readEan13(
					Float32Array.from(
						{ length: w },
						(_, i) => (grey(i, y - 1) + grey(i, y) + grey(i, y + 1)) / 3
					)
				) ??
				readEan13(
					Float32Array.from(
						{ length: h },
						(_, i) => (grey(x - 1, i) + grey(x, i) + grey(x + 1, i)) / 3
					)
				);
			if (code) return code;
		}
		return null;
	}

	async function found(raw: string) {
		const isbn = isbn13(raw);
		if (!isbn) return void (message = m.scan.notABook);
		looking = isbn;
		message = '';
		done();
		try {
			const res = await postAction(`${resolve('search')}?/open`, {
				type: 'book',
				provider: 'isbn13',
				externalId: isbn
			});
			const result = deserialize(await res.text());
			// Closed while it looked: the page stays
			if (closed) return;
			if (result.type === 'redirect') {
				dialog?.close();
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- the action's own redirect
				return void goto(result.location);
			}
			message =
				result.type === 'failure' && result.status === 404 ? m.scan.notFound : m.scan.failed;
		} catch {
			message = m.scan.failed;
		}
		looking = null;
	}
</script>

<dialog
	bind:this={dialog}
	use:sheetdrag
	aria-labelledby="scan-title"
	onclose={() => (scanUi.open = false)}
	onclick={(e) => e.target === dialog && dialog.close()}
	class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[30rem] md:rounded-2xl md:border"
>
	<div
		class="flex flex-col gap-4 p-4 pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))] sm:p-5"
	>
		<span aria-hidden="true" class="h-1.5 w-10 self-center rounded-full bg-line md:hidden"></span>
		<div class="flex items-center justify-between gap-3">
			<h2 id="scan-title" class="h2">{m.scan.title}</h2>
			<button type="button" class="btn-ghost min-h-9" onclick={() => dialog?.close()}
				>{m.common.cancel}</button
			>
		</div>
		{#if camera !== 'none'}
			<div class="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black">
				<video bind:this={video} playsinline muted class="size-full object-cover"></video>
				<span
					aria-hidden="true"
					class="absolute inset-x-[12%] inset-y-[30%] rounded-xl border-2 border-white/80"
				></span>
			</div>
		{/if}
		<p role="status" class="text-sm text-muted">
			{looking
				? m.scan.searching(looking)
				: message || (camera === 'none' ? m.scan.noCamera : m.scan.help)}
		</p>
		<form
			class="flex gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				found(typed);
			}}
		>
			<input
				bind:value={typed}
				inputmode="numeric"
				autocomplete="off"
				placeholder="978…"
				aria-label={m.scan.type}
				class="field min-w-0 flex-1"
			/>
			<button class="btn-accent" disabled={!typed.trim() || !!looking}>{m.scan.find}</button>
		</form>
	</div>
</dialog>
