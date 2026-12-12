import { error } from '@sveltejs/kit';
import { db, getBoss } from '#lib/server/app.ts';
import { dateFormat } from '#lib/server/calendar.ts';
import { viewerId } from '#lib/server/guard.ts';
import { personKey, personPage } from '#lib/server/people.ts';
import { messages } from '#lib/i18n/index.ts';
import type { PageServerLoad } from './$types';

// Someone's page (#159), public like the media page
export const load: PageServerLoad = async ({ params, locals }) => {
	const t = messages(locals.locale);
	const provider = personKey(params.provider, params.id);
	if (!provider) error(404, t.errors.personNotFound);
	let person;
	try {
		person = await personPage(db, await getBoss(), provider, params.id, viewerId(locals));
	} catch (err) {
		console.error('[people] provider failed', err);
		error(503, t.errors.personUnavailable);
	}
	if (!person) error(404, t.errors.personNotFound);
	const { birthday } = person;
	return {
		person: {
			...person,
			birthday:
				birthday && birthday.length === 10
					? dateFormat(locals.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(
							new Date(`${birthday}T12:00:00Z`)
						)
					: birthday
		}
	};
};
