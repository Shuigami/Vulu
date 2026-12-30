import { deserialize } from '$app/forms';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { i18n } from './i18n/page.svelte';
import { opening, startOpening } from './opening.svelte';
import { postAction, toastError } from './toast.svelte';

/**
 * Opens a provider result not in the catalogue yet: imported by the search page's `open` action,
 * then its page, unless the member went elsewhere meanwhile (#148). For places that cannot hold
 * the form themselves (inside another form).
 */
export async function openResult(r: { type: string; provider?: string; externalId?: string }) {
	const stillHere = startOpening();
	const res = await postAction(`${resolve('search')}?/open`, {
		type: r.type,
		provider: r.provider ?? '',
		externalId: r.externalId ?? ''
	}).catch(() => null);
	const result = res?.ok ? deserialize(await res.text()) : null;
	if (!stillHere()) return;
	if (result?.type === 'redirect') {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- given by the server's redirect
		await goto(result.location);
	} else toastError(i18n.m.search.importFailed);
	opening.active = false;
}
