// App-only (reads app.ts): imports a provider result posted by a page (search results, quick
// start cards) through the worker, which alone calls providers.
import { error, fail } from '@sveltejs/kit';
import { getBoss } from './app';
import { QUEUES, requestJob, type ImportOutput } from './jobs';
import { isMediaType } from '../labels';
import { messages, type Locale } from '../i18n';

const PROVIDERS = ['tmdb', 'anilist', 'openlibrary', 'isbn13'] as const;

/**
 * The catalogue id of the work named by the form's `type`, `provider` and `externalId`,
 * imported if needed; a `fail` (503 worker unavailable, 404 gone at the provider) otherwise.
 */
export async function importResult(form: FormData, locale: Locale) {
	const m = messages(locale);
	const type = form.get('type');
	const provider = form.get('provider');
	const externalId = String(form.get('externalId') ?? '');
	if (
		!isMediaType(type) ||
		!PROVIDERS.includes(provider as (typeof PROVIDERS)[number]) ||
		!/^[\w-]{1,64}$/.test(externalId)
	) {
		error(400, m.errors.invalidWork);
	}

	let mediaId: number | null;
	try {
		const boss = await getBoss();
		({ mediaId } = await requestJob<ImportOutput>(
			boss,
			QUEUES.importMedia,
			{ type, provider, externalId },
			// A book is looked for in two catalogues, under every record it has
			type === 'book' ? 45_000 : 20_000
		));
	} catch {
		return fail(503, { importError: m.search.importFailed });
	}
	return mediaId ?? fail(404, { importError: m.search.notAtProvider });
}
