/** The completion date picker (#102), opened from the media page (CompletionDate.svelte). */
import { intlLocale, messages, type Locale } from './i18n';
import type { MediaType } from './labels';

export type CompletedOn = {
	completedOn: string | null;
	completedPrecision: 'day' | 'month' | 'year' | 'unknown';
	completedAtRelease: boolean;
};

export type CompletionTarget = {
	mediaId: number;
	type: MediaType;
	/** Release date (YYYY-MM-DD), null when there is none; left out when the page does not know it. */
	release?: string | null;
	/** A past viewing to redate, instead of the entry's own completion. */
	eventId?: number;
	/** Adds a viewing before this one instead of dating the current one. */
	add?: boolean;
	/** The date just saved, for a place that is not drawn from the page's data (the quick add). */
	onset?: (date: CompletedOn) => void;
};

export const completion = $state<{ target: CompletionTarget | null }>({ target: null });

export const editCompletion = (target: CompletionTarget) => (completion.target = target);

/** "Watched on 12 Mar 2024", with the precision known (#102). Plain dates, read in UTC. */
export function completionText(
	{ completedOn: on, completedPrecision: precision, completedAtRelease }: CompletedOn,
	read: boolean,
	locale: Locale
) {
	const m = messages(locale);
	if (!on || precision === 'unknown') return m.completion.label('unknown', '', read);
	const format = (options: Intl.DateTimeFormatOptions) =>
		new Intl.DateTimeFormat(intlLocale[locale], { ...options, timeZone: 'UTC' }).format(
			Date.parse(on)
		);
	const date =
		precision === 'year'
			? on.slice(0, 4)
			: precision === 'month'
				? format({ month: 'long', year: 'numeric' })
				: format({ day: 'numeric', month: 'short', year: 'numeric' });
	return m.completion.label(completedAtRelease ? 'release' : precision, date, read);
}
