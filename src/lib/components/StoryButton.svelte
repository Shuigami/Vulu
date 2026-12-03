<script lang="ts">
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const m = $derived(i18n.m);

	// A story image (1080x1920, #93): handed to the share sheet as a file where the device can share
	// files (Web Share API Level 2), downloaded otherwise (and without JavaScript)
	let {
		href,
		file,
		title,
		class: cls = 'btn-ghost'
	}: { href: string; file: string; title: string; class?: string } = $props();

	// Fetched from the press on: the share sheet needs the user's gesture, which a slow
	// rendering after the click could outlast
	let image: Promise<File | null> | null = null;
	const load = () =>
		(image ??= fetch(href)
			.then((r) => (r.ok ? r.blob() : null))
			.then((b) => (b ? new File([b], file, { type: 'image/png' }) : null))
			.catch(() => null));

	const canShareFiles = () =>
		typeof navigator.canShare === 'function' &&
		navigator.canShare({ files: [new File([], file, { type: 'image/png' })] });

	async function open(e: MouseEvent) {
		if (!canShareFiles()) return; // the link downloads it
		e.preventDefault();
		const f = await load();
		try {
			if (f) return void (await navigator.share({ files: [f], title }));
		} catch (err) {
			if ((err as Error).name === 'AbortError') return; // closed by the user
		}
		// No image, or sharing refused (the gesture expired): download it instead
		const a = Object.assign(document.createElement('a'), { href, download: file });
		a.click();
	}
</script>

<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- href is built on resolve() by the caller -->
<a {href} download={file} class={cls} onpointerdown={load} onclick={open}>{m.common.storyImage}</a>
