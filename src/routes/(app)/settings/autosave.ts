import type { SubmitFunction } from '$app/forms';
import { done, toastError } from '#lib/toast.svelte.ts';

/**
 * `use:enhance` for a choice saved as soon as it changes (#186): the success haptic, or a toast
 * and `revert()` to put the previous value back.
 */
export const autosave =
	(revert: () => void, failed: () => string): SubmitFunction =>
	() =>
	async ({ result, update }) => {
		if (result.type === 'success') {
			done();
			return update({ reset: false });
		}
		revert();
		const error = result.type === 'failure' ? result.data?.error : null;
		toastError(typeof error === 'string' ? error : failed());
	};
