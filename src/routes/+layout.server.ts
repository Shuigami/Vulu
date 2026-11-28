import type { LayoutServerLoad } from './$types';

// The page's language, read by components through src/lib/i18n/page.svelte.ts
export const load: LayoutServerLoad = ({ locals }) => ({ locale: locals.locale });
