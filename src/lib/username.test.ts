import { describe, expect, it } from 'vitest';
import { USERNAME_RE, usernameFrom } from './username';

describe('a username put right while it is typed', () => {
	it('drops accents, and joins the words', () => {
		expect(usernameFrom('Camille Léa')).toBe('Camille_Lea');
		expect(usernameFrom('jean-pierre.dupont')).toBe('jean_pierre_dupont');
	});

	it('leaves a valid one alone, a trailing _ included: more is coming', () => {
		expect(usernameFrom('camille_')).toBe('camille_');
		expect(usernameFrom('a__b')).toBe('a__b');
	});

	it('does not pile up _ while spaces are typed, nor start with one', () => {
		expect(usernameFrom('camille_ ')).toBe('camille_');
		expect(usernameFrom('  camille')).toBe('camille');
	});

	it('never goes past the limit', () => {
		expect(usernameFrom('x'.repeat(40))).toMatch(USERNAME_RE);
	});
});
