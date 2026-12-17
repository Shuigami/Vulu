import { beforeEach, describe, expect, it } from 'vitest';
import {
	clearSearches,
	forgetSearch,
	readRecent,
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
		recent.list = [];
	});

	it('keeps the latest first, once whatever the case, and at most 8', () => {
		rememberSearch('dune');
		rememberSearch(' Frieren ');
		rememberSearch('DUNE');
		rememberSearch('x'); // too short
		expect(recentSearches().map((r) => r.q)).toEqual(['DUNE', 'Frieren']);
		for (let i = 0; i < 10; i++) rememberSearch(`query ${i}`);
		expect(recentSearches()).toHaveLength(RECENT_MAX);
		expect(recentSearches()[0].q).toBe('query 9');
	});

	it('reads them back from the device, removes one or all', () => {
		rememberSearch('dune');
		rememberSearch('frieren');
		expect(readRecent().map((r) => r.q)).toEqual(['frieren', 'dune']);
		forgetSearch({ q: 'FRIEREN', type: null });
		expect(recentSearches()).toEqual([{ q: 'dune', type: null }]);
		clearSearches();
		expect(recentSearches()).toEqual([]);
	});

	it('keeps the type searched in, one entry per query and type (#169)', () => {
		rememberSearch('monster', 'manga');
		rememberSearch('Monster', 'anime');
		rememberSearch('MONSTER', 'manga');
		expect(recentSearches()).toEqual([
			{ q: 'MONSTER', type: 'manga' },
			{ q: 'Monster', type: 'anime' }
		]);
		forgetSearch({ q: 'monster', type: 'anime' });
		expect(recentSearches()).toEqual([{ q: 'MONSTER', type: 'manga' }]);
	});

	it('reads lists stored before types (#169)', () => {
		localStorage.setItem(
			'vulu:recent-searches',
			JSON.stringify(['dune', { q: 'x', type: 'bad' }, 3])
		);
		expect(readRecent()).toEqual([
			{ q: 'dune', type: null },
			{ q: 'x', type: null }
		]);
	});

	it('survives broken storage', () => {
		localStorage.setItem('vulu:recent-searches', '{not json');
		expect(readRecent()).toEqual([]);
	});
});
