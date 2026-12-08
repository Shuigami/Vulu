import { isSpoilerMode, type SpoilerMode } from '#lib/labels.ts';
import type { LayoutServerLoad } from './$types';

// Browsing is open to signed-out visitors; personal pages and actions call requireUser.
export const load: LayoutServerLoad = ({ locals }) => ({
	user: locals.user && {
		// Always set: the sign-up hook picks one (src/lib/server/auth)
		username: locals.user.username!,
		displayName: locals.user.name,
		avatarUrl: locals.user.image ?? null
	},
	ratingScale: locals.user?.ratingScale ?? 5,
	// Signed-out visitors see everything (#125)
	spoilers: (locals.user && isSpoilerMode(locals.user.spoilers)
		? locals.user.spoilers
		: 'off') as SpoilerMode
});
