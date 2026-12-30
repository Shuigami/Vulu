import { deserialize } from '$app/forms';
import { i18n } from '#lib/i18n/page.svelte.ts';
import { postAction, toastError } from '#lib/toast.svelte.ts';
import type { QuickCard } from '#lib/server/quickstart.ts';

export type Choice = 'seen' | 'want' | 'current' | 'skip';

/** Imports asked of the worker together: the others wait their turn here, not in its queue. */
const AT_ONCE = 3;

/**
 * What the quick start saves behind the screen: every tap shows at once. The requests about one
 * work follow each other, so a choice taken back right away is never saved after its removal.
 */
export class QuickSaves {
	/** Works added so far, those still on their way included. */
	added = $state(0);
	// Bookkeeping, never drawn
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#chains = new Map<string, Promise<unknown>>();
	/** Catalogue ids of the works added here (provider results are imported on the way). */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#ids = new Map<string, number>();
	/** Those that were not in the library before: the only ones taking a choice back removes. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	#mine = new Set<string>();
	#running = 0;
	#waiting: (() => void)[] = [];

	async #slot<T>(run: () => Promise<T>) {
		if (this.#running >= AT_ONCE) await new Promise<void>((go) => this.#waiting.push(go));
		this.#running++;
		try {
			return await run();
		} finally {
			this.#running--;
			this.#waiting.shift()?.();
		}
	}

	#next<T>(card: QuickCard, run: () => Promise<T>): Promise<T> {
		const next = (this.#chains.get(card.key) ?? Promise.resolve())
			.catch(() => {})
			.then(() => this.#slot(run));
		this.#chains.set(card.key, next);
		return next;
	}

	async #post(action: string, card: QuickCard, fields: Record<string, string | number>) {
		const res = await postAction(`?/${action}`, {
			mediaId: this.#ids.get(card.key) ?? card.mediaId ?? '',
			type: card.type,
			provider: card.provider ?? '',
			externalId: card.externalId ?? '',
			...fields
		});
		const result = deserialize(await res.text());
		if (result.type !== 'success') throw new Error(action);
		return result.data as { mediaId?: number; added?: boolean } | undefined;
	}

	/** Whether the choice was saved; a failure says so. */
	async mark(card: QuickCard, choice: Choice) {
		const counts = choice !== 'skip';
		if (counts) this.added++;
		try {
			await this.#next(card, async () => {
				const saved = await this.#post('mark', card, { choice });
				if (saved?.mediaId) this.#ids.set(card.key, saved.mediaId);
				if (saved?.added) this.#mine.add(card.key);
			});
			return true;
		} catch {
			if (counts) this.added--;
			toastError(i18n.m.quickStart.failed(card.title));
			return false;
		}
	}

	async undo(card: QuickCard, choice: Choice) {
		const counts = choice !== 'skip';
		if (counts) this.added--;
		try {
			await this.#next(card, async () => {
				if (counts && !this.#mine.delete(card.key)) return;
				await this.#post('undo', card, { choice });
			});
		} catch {
			if (counts) this.added++;
			toastError(i18n.m.quickStart.failed(card.title));
		}
	}

	/** `halves`: 1 to 10, 0 clears the rating. */
	async rate(card: QuickCard, halves: number) {
		try {
			await this.#next(card, () => this.#post('rate', card, { halves }));
			return true;
		} catch {
			toastError(i18n.m.quickStart.failed(card.title));
			return false;
		}
	}

	/** Once everything asked so far is saved, or after `ms`. */
	settled(ms: number) {
		return Promise.race([
			Promise.allSettled(this.#chains.values()),
			new Promise((resolve) => setTimeout(resolve, ms))
		]);
	}
}
