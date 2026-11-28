// Messages for Better Auth error codes, from the dictionaries (`auth` in src/lib/i18n).
import type { Messages } from './i18n';

export function authErrorMessage(code: string | null | undefined, m: Messages): string {
	return (code && m.auth[code.toUpperCase()]) || m.auth.unknown;
}
