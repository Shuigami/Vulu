/**
 * Where the reader is in a book, set in place (its page, the home "Continue" row): shown at once,
 * saved shortly after the last move (a drag of the ruler is one change), and undone for a few
 * seconds. One instance per book shown; changes are sent one after the other.
 */
import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { resolve } from '$app/paths';
import type { PlaceUndo } from './book-progress';
import type { BookUnit } from './labels';
import { done, toastError } from './toast.svelte';

const SETTLE_MS = 1200;
const UNDO_MS = 6000;

type Options = {
	mediaId: number;
	/** What the book is counted in. */
	unit: () => BookUnit;
	/** The page (or chapter) the server knows. */
	saved: () => number;
	failed: () => string;
	/** The change finished the book; its score, null when not rated. */
	oncompleted?: (score: number | null) => void;
	onundone?: () => void;
};

export class BookPlace {
	#o: Options;
	#local = $state<number | null>(null);
	/** What the notice counts from: the page before the first of the changes it sums up. */
	#from = $state<number | null>(null);
	/** A change said in words ("Chapter 5 finished") rather than in pages. */
	#label = $state<string | null>(null);
	saved = $state(false);
	#undo: PlaceUndo | null = null;
	/** Counts the changes: only the last one sent settles what is shown. */
	#seq = 0;
	#settle: ReturnType<typeof setTimeout> | undefined;
	#bye: ReturnType<typeof setTimeout> | undefined;
	#queue: Promise<boolean> = Promise.resolve(true);

	constructor(o: Options) {
		this.#o = o;
	}

	/** The page shown: the one just set, else the server's. */
	get page() {
		return this.#local ?? this.#o.saved();
	}
	/** The change the notice sums up; null when there is none. */
	get notice(): { label: string | null; gain: number } | null {
		if (this.#from === null) return null;
		const gain = this.page - this.#from;
		return this.#label || gain ? { label: this.#label, gain } : null;
	}

	#begin() {
		clearTimeout(this.#bye);
		this.#seq++;
		this.#from ??= this.page;
		this.saved = false;
	}

	/** Follows the finger: saved once it has stopped for a moment. */
	move(page: number) {
		if (page === this.page) return;
		this.#begin();
		this.#label = null;
		this.#local = page;
		clearTimeout(this.#settle);
		this.#settle = setTimeout(() => this.flush(), SETTLE_MS);
	}

	/** A page given outright (typed, the end of a chapter): saved right away. */
	set(page: number) {
		this.move(page);
		this.flush();
	}

	/** Sends the page still waiting (the page is left, the app goes to the background). */
	flush() {
		if (this.#settle === undefined) return;
		clearTimeout(this.#settle);
		this.#settle = undefined;
		void this.#send('place', { unit: this.#o.unit(), progress: this.page });
	}

	/** Another change of place (a chapter's end, the whole book), with its own words. */
	act(action: 'place' | 'mark' | 'finish', fields: Record<string, string | number>, label: string) {
		this.flush();
		this.#begin();
		this.#label = label;
		return this.#send(action, fields);
	}

	#clear() {
		clearTimeout(this.#bye);
		this.#from = this.#label = this.#undo = null;
		this.saved = false;
	}

	async #post(action: string, fields: Record<string, string | number>) {
		const body = new FormData();
		for (const [k, v] of Object.entries(fields)) body.set(k, String(v));
		// By the book's address, and kept alive: the page may be left before it is sent
		const res = await fetch(
			`${resolve('/(app)/media/[id]', { id: String(this.#o.mediaId) })}?/${action}`,
			{ method: 'POST', body, headers: { 'x-sveltekit-action': 'true' }, keepalive: true }
		);
		const result = deserialize(await res.text());
		if (result.type !== 'success') throw new Error(action);
		return (result.data ?? {}) as { completed?: boolean; score?: number | null; undo?: PlaceUndo };
	}

	/** After what is already on its way; the reload does not hold the next change back. */
	#next(task: () => Promise<void>) {
		return (this.#queue = this.#queue.then(async () => {
			try {
				await task();
				return true;
			} catch {
				toastError(this.#o.failed());
				return false;
			}
		}));
	}
	/** The server's figures are in: they take over, unless another change was made meanwhile. */
	async #reload(seq: number) {
		await invalidateAll();
		if (this.#seq === seq) this.#local = null;
	}

	async #send(action: string, fields: Record<string, string | number>) {
		const seq = this.#seq;
		const ok = await this.#next(async () => {
			const { completed, score, undo } = await this.#post(action, fields);
			// Several changes under one notice: undone together, back to the first
			if (undo)
				this.#undo = this.#undo
					? { state: this.#undo.state, events: [...this.#undo.events, ...undo.events] }
					: undo;
			if (this.#seq === seq) {
				this.saved = true;
				clearTimeout(this.#bye);
				this.#bye = setTimeout(() => this.#clear(), UNDO_MS);
			}
			done();
			if (completed) this.#o.oncompleted?.(score ?? null);
		});
		if (!ok && this.#seq === seq) this.#clear();
		await this.#reload(seq);
	}

	/** Back to before the change shown, at once. */
	async undo() {
		clearTimeout(this.#settle);
		this.#settle = undefined;
		clearTimeout(this.#bye);
		const seq = ++this.#seq;
		this.#local = this.#from;
		this.#from = this.#label = null;
		this.saved = false;
		await this.#next(async () => {
			const undo = this.#undo;
			this.#undo = null;
			if (undo) {
				await this.#post('unplace', { undo: JSON.stringify(undo) });
				this.#o.onundone?.();
			}
			done();
		});
		await this.#reload(seq);
	}
}
