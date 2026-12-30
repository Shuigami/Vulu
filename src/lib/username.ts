/** Same rule as the users_username_check constraint. */
export const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/;
export const USERNAME_MAX = 30;

/** What is typed, as a username: accents dropped, anything else not allowed becomes one `_`. */
export const usernameFrom = (typed: string) =>
	typed
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/^[^a-zA-Z0-9_]+/, '')
		.replace(/_*[^a-zA-Z0-9_]+_*/g, '_')
		.slice(0, USERNAME_MAX);
