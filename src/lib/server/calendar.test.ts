import { describe, expect, it } from 'vitest';
import {
	episodeLabel,
	eventWhen,
	monthGrid,
	monthLabel,
	monthRange,
	shiftMonth,
	timeAgo
} from './calendar';

describe('monthGrid', () => {
	it('starts on Monday and pads with the neighbouring months', () => {
		// 1 November 2026 is a Sunday
		const grid = monthGrid('2026-11', 'fr');
		expect(grid).toHaveLength(42);
		expect(grid[0]).toMatchObject({ key: '2026-10-26', inMonth: false });
		expect(grid[6]).toMatchObject({ key: '2026-11-01', day: 1, inMonth: true });
		expect(grid[35]).toMatchObject({ key: '2026-11-30', inMonth: true });
		expect(grid[36]).toMatchObject({ key: '2026-12-01', inMonth: false });
		expect(grid[6].label).toBe('dimanche 1 novembre');
		expect(monthGrid('2026-11', 'en')[6].label).toBe('Sunday 1 November');
	});

	it('uses four weeks when the month fits', () => {
		// February 2027 starts on a Monday and has 28 days
		const grid = monthGrid('2027-02', 'en');
		expect(grid).toHaveLength(28);
		expect(grid.every((c) => c.inMonth)).toBe(true);
	});
});

describe('months', () => {
	it('shifts across years', () => {
		expect(shiftMonth('2026-12', 1)).toBe('2027-01');
		expect(shiftMonth('2026-01', -1)).toBe('2025-12');
	});

	it('bounds the month at Paris midnights', () => {
		const { from, to } = monthRange('2026-11');
		expect(from.toISOString()).toBe('2026-10-31T23:00:00.000Z');
		expect(to.toISOString()).toBe('2026-11-30T23:00:00.000Z');
	});

	it('labels the month in the page language', () => {
		expect(monthLabel('2026-11', 'fr')).toBe('novembre 2026');
		expect(monthLabel('2026-11', 'en')).toBe('November 2026');
	});
});

describe('labels', () => {
	it('names episodes', () => {
		expect(episodeLabel({ seasonNumber: null, number: 12 }, 'en')).toBe('Ep. 12');
		expect(episodeLabel({ seasonNumber: null, number: 12 }, 'fr')).toBe('Ép. 12');
		expect(episodeLabel({ seasonNumber: 0, number: 1 }, 'fr')).toBe('Spécial 1');
		expect(episodeLabel({ seasonNumber: 2, number: 3 }, 'en')).toBe('S2E3');
	});

	it('says how long ago', () => {
		const now = new Date('2026-11-20T12:00:00Z');
		expect(timeAgo(new Date('2026-11-20T09:00:00Z'), 'en', now)).toBe('3 h ago');
		expect(timeAgo(new Date('2026-11-20T09:00:00Z'), 'fr', now)).toBe('il y a 3 h');
		expect(timeAgo(new Date('2026-11-19T09:00:00Z'), 'en', now)).toBe('yesterday');
		expect(timeAgo(new Date('2026-11-02T09:00:00Z'), 'fr', now)).toBe('2 nov.');
		expect(timeAgo(new Date('2019-03-12T12:00:00Z'), 'fr', now)).toBe('12 mars 2019');
		expect(eventWhen(new Date('2019-01-01T12:00:00Z'), 'year', 'fr', now)).toBe('2019');
		expect(eventWhen(new Date('2024-03-01T12:00:00Z'), 'month', 'en', now)).toBe('March 2024');
		expect(eventWhen(now, 'unknown', 'fr', now)).toBe('date inconnue');
	});
});
