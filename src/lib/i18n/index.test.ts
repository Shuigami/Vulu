import { describe, expect, it } from 'vitest';
import { acceptedLocale, messages, statusName } from './index';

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

describe('one name per status, by type', () => {
	it('says seen for what is watched, read for what is read', () => {
		const fr = messages('fr');
		expect(statusName(fr, 'planned', 'movie')).toBe('À voir');
		expect(statusName(fr, 'planned', 'book')).toBe('À lire');
		expect(statusName(fr, 'completed', 'tv')).toBe('Vu');
		expect(statusName(fr, 'completed', 'manga')).toBe('Lu');
		expect(statusName(fr, 'in_progress', 'book')).toBe('En cours');
		// Types mixed: the names of what is watched
		expect(statusName(fr, 'completed')).toBe('Vu');
		expect(statusName(messages('en'), 'completed', 'book')).toBe('Read');
	});
});
