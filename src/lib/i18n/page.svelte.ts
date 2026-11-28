// Component side: the page's language comes from the root layout (src/routes/+layout.server.ts).
import { page } from '$app/state';
import { DEFAULT_LOCALE, isLocale, messages, type Locale } from './index';

export const i18n = {
	get locale(): Locale {
		const l = page.data.locale;
		return isLocale(l) ? l : DEFAULT_LOCALE;
	},
	get m() {
		return messages(this.locale);
	}
};
