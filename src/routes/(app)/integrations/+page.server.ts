import { randomBytes } from 'node:crypto';
import { fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { integrations } from '#lib/server/db/schema.ts';
import { JELLYFIN_TEMPLATE } from '#lib/server/jellyfin.ts';
import type { RecentEvent } from '#lib/server/scrobble.ts';
import { messages } from '#lib/i18n/index.ts';
import type { Actions, PageServerLoad } from './$types';

/** 32 random bytes: the webhook URL is the only credential Jellyfin holds. */
const newToken = () => randomBytes(32).toString('base64url');
const mine = (userId: string) =>
	and(eq(integrations.userId, userId), eq(integrations.kind, 'jellyfin'));

export const load: PageServerLoad = async ({ locals, url }) => {
	const [jellyfin] = await db
		.select()
		.from(integrations)
		.where(mine(requireUser(locals, url).id));
	const settings = (jellyfin?.settings ?? {}) as { jellyfinUser?: string; recent?: RecentEvent[] };
	return {
		jellyfin: jellyfin && {
			enabled: jellyfin.enabled,
			webhookUrl: `${url.origin}/hooks/jellyfin/${jellyfin.webhookToken}`,
			jellyfinUser: settings.jellyfinUser ?? '',
			lastEventAt: jellyfin.lastSyncedAt?.toISOString() ?? null,
			recent: settings.recent ?? []
		},
		template: JELLYFIN_TEMPLATE
	};
};

export const actions: Actions = {
	create: async ({ locals, url }) => {
		await db
			.insert(integrations)
			.values({ userId: requireUser(locals, url).id, kind: 'jellyfin', webhookToken: newToken() })
			.onConflictDoNothing();
	},

	/** Invalidates the old URL, e.g. if it leaked. */
	regenerate: async ({ locals, url }) => {
		await db
			.update(integrations)
			.set({ webhookToken: newToken() })
			.where(mine(requireUser(locals, url).id));
	},

	save: async ({ request, locals, url }) => {
		const form = await request.formData();
		const jellyfinUser = String(form.get('jellyfinUser') ?? '').trim();
		const m = messages(locals.locale).integrations;
		if (jellyfinUser.length > 100) return fail(400, { error: m.userTooLong });
		const [current] = await db
			.select({ settings: integrations.settings })
			.from(integrations)
			.where(mine(requireUser(locals, url).id));
		if (!current) return fail(404, { error: m.notFound });
		await db
			.update(integrations)
			.set({
				enabled: form.get('enabled') === 'on',
				settings: { ...current.settings, jellyfinUser: jellyfinUser || undefined }
			})
			.where(mine(requireUser(locals, url).id));
		return { saved: true };
	},

	remove: async ({ locals, url }) => {
		await db.delete(integrations).where(mine(requireUser(locals, url).id));
	}
};
