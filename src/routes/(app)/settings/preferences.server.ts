import { fail, type RequestEvent } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { setPreferences } from '#lib/server/settings.ts';
import { messages } from '#lib/i18n/index.ts';

/** The `preferences` action of the sections that save choices one at a time (#186). */
export async function preferences({ request, locals, url }: RequestEvent) {
	const error = await setPreferences(db, requireUser(locals, url).id, await request.formData());
	return error ? fail(400, { error: messages(locals.locale).settings[error] }) : { saved: true };
}
