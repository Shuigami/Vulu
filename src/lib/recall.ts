// What this tab has already shown, so that coming back to a page shows it at once instead of
// playing its loading again. In memory only, and only ever filled in the browser.

/** Posters loaded since the app opened: the browser has them, they need no fade nor placeholder. */
const posters = new Set<string>();
export const posterSeen = (src: string | null | undefined) => !!src && posters.has(src);
export const rememberPoster = (src: string | null) => void (src && posters.add(src));

/** The last lists a page streamed, by key (who is looking and in which language included). */
const lists = new Map<string, unknown>();
export const recall = <T>(key: string) => lists.get(key) as T | undefined;
export const remember = (key: string, value: unknown) => void lists.set(key, value);
