import { beforeEach, describe, expect, it } from 'vitest';
import {
	clearSearches,
	forgetSearch,
	recent,
	recentSearches,
	rememberSearch,
	RECENT_MAX
} from './recent-searches.svelte';

describe('recent searches (#128)', () => {
	beforeEach(() => {
		const store = new Map<string, string>();
		globalThis.localStorage = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => void store.set(k, v),
			removeItem: (k: string) => void store.delete(k)
		} as Storage;
		recent.loaded = false;
	});

	it('keeps the latest first, once whatever the case, and at most 8', () => {
		rememberSearch('dune');
		rememberSearch(' Frieren ');
		rememberSearch('DUNE');
		rememberSearch('x'); // too short
		expect(recentSearches()).toEqual(['DUNE', 'Frieren']);
		for (let i = 0; i < 10; i++) rememberSearch(`query ${i}`);
		expect(recentSearches()).toHaveLength(RECENT_MAX);
		expect(recentSearches()[0]).toBe('query 9');
	});

	it('reads them back from the device, removes one or all', () => {
		rememberSearch('dune');
		rememberSearch('frieren');
		recent.loaded = false;
		expect(recentSearches()).toEqual(['frieren', 'dune']);
		forgetSearch('FRIEREN');
		expect(recentSearches()).toEqual(['dune']);
		clearSearches();
		expect(recentSearches()).toEqual([]);
	});

	it('survives broken storage', () => {
		localStorage.setItem('vulu:recent-searches', '{not json');
		expect(recentSearches()).toEqual([]);
	});
});
