// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { Locale } from '#lib/i18n/index.ts';
import type { Session, SessionUser } from '#lib/server/auth/index.ts';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			user: SessionUser | null;
			session: Session | null;
			locale: Locale;
		}
		interface PageData {
			/** Set by src/routes/+layout.server.ts */
			locale: Locale;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
