import { error } from '@sveltejs/kit';
import { dev } from '$app/env';
import { db } from '#lib/server/app.ts';
import { findUser } from '#lib/server/social.ts';
import { viewerId as viewerOf } from '#lib/server/guard.ts';
import {
	RECAP_RELEASE,
	RECAP_STARS_MIN,
	RECAP_YEAR,
	recapOpen,
	releaseLabel,
	yearRecap
} from '#lib/server/recap.ts';
import { messages } from '#lib/i18n/index.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const viewerId = viewerOf(locals);
	const user = await findUser(db, params.username, viewerId);
	if (!user) error(404, messages(locals.locale).errors.profileNotFound);
	// `?apercu` opens it early in development only, to work on the page
	const preview = dev && url.searchParams.has('apercu');
	const open = recapOpen() || preview;
	return {
		owner: {
			username: user.username,
			name: user.displayName || user.username,
			avatarUrl: user.avatarUrl
		},
		isSelf: user.id === viewerId,
		year: RECAP_YEAR,
		release: RECAP_RELEASE.toISOString(),
		releaseLabel: releaseLabel(locals.locale),
		preview,
		starsMin: RECAP_STARS_MIN,
		// Before the release nothing is computed, so nothing can leak into the page
		recap: open ? await yearRecap(db, user.id, viewerId) : null
	};
};
