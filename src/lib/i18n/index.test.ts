import { describe, expect, it } from 'vitest';
import { acceptedLocale } from './index';

describe('language of a first visit', () => {
	it('takes the browser’s preferred language among those of the interface', () => {
		expect(acceptedLocale('fr-CA,fr;q=0.9,en;q=0.8')).toBe('fr');
		expect(acceptedLocale('en-US,en;q=0.9,fr;q=0.8')).toBe('en');
		expect(acceptedLocale('de-DE, de;q=0.9, fr;q=0.7, en;q=0.3')).toBe('fr');
	});

	it('follows the weights, not the order', () => {
		expect(acceptedLocale('en;q=0.5, fr')).toBe('fr');
		expect(acceptedLocale('fr;q=0, en;q=0.1')).toBe('en');
	});

	it('falls back to English', () => {
		expect(acceptedLocale(null)).toBe('en');
		expect(acceptedLocale('*')).toBe('en');
		expect(acceptedLocale('ja, frr;q=0.9')).toBe('en');
	});
});
