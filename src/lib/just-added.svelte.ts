/**
 * A work just added as seen from a list of results (quick add, search): rated and dated on the
 * spot, both saved at once.
 */
import { deserialize } from '$app/forms';
import { resolve } from '$app/paths';
import { editCompletion, type CompletedOn } from './completion.svelte';
import { i18n } from './i18n/page.svelte';
import type { MediaType } from './labels';
import { forgetRating } from './rating.svelte';
import { done, postAction, toastError } from './toast.svelte';

export class JustAdded {
	/** Half stars, 0: not rated. */
	rated = $state(0);
	/** The date assumed, then the one given; null when the work is not finished. */
	completed = $state<CompletedOn | null>(null);
	/** Whether the date assumed is still offered for a change (WatchedWhen). */
	asking = $state(false);
	busy = $state(false);

	constructor(
		readonly work: { mediaId: number; type: MediaType },
		completed: CompletedOn | null,
		rated = 0
	) {
		this.completed = completed;
		this.asking = !!completed;
		this.rated = rated;
	}

	async #post(action: string, fields: Record<string, string | number>) {
		const page = resolve('/(app)/media/[id]', { id: String(this.work.mediaId) });
		const res = await postAction(`${page}?/${action}`, fields).catch(() => null);
		const result = res?.ok ? deserialize(await res.text()) : null;
		return result?.type === 'success' ? (result.data ?? {}) : null;
	}

	/** The same star again clears the rating. */
	rate = async (star: number) => {
		const before = this.rated;
		this.rated = star === before ? 0 : star;
		if (!(await this.#post('rate', { halves: this.rated }))) {
			this.rated = before;
			return toastError(i18n.m.quickAdd.failed);
		}
		forgetRating(this.work.mediaId);
		done();
	};

	setWhen = async (choice: 'unknown' | 'today') => {
		this.busy = true;
		const saved = await this.#post('completedDate', { choice });
		this.busy = false;
		if (!saved) return toastError(i18n.m.completion.failed);
		this.completed = saved.completed as CompletedOn;
		done();
	};

	/** Any other date, in the sheet. */
	otherWhen = () =>
		editCompletion({
			mediaId: this.work.mediaId,
			type: this.work.type,
			onset: (date) => {
				this.completed = date;
				this.asking = false;
			}
		});
}
