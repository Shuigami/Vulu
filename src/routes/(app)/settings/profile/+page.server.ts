import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { removeAvatar, saveAvatar, setDisplayName } from '#lib/server/profile.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	profile: async ({ request, locals, url }) => {
		const userId = requireUser(locals, url).id;
		const form = await request.formData();
		await setDisplayName(db, userId, String(form.get('displayName') ?? ''));
		const file = form.get('avatar');
		if (file instanceof File && file.size > 0) {
			const result = await saveAvatar(db, userId, new Uint8Array(await file.arrayBuffer()));
			const m = messages(locals.locale).settings;
			if (result === 'invalid') return fail(400, { profileError: m.badImage });
			if (result === 'too_large') return fail(400, { profileError: m.heavyImage });
		}
		return { profileSaved: true };
	},
	removeAvatar: async ({ locals, url }) => {
		await removeAvatar(db, requireUser(locals, url).id);
		return { profileSaved: true };
	}
};
