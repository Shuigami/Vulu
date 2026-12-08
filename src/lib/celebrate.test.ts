import { describe, expect, it } from 'vitest';
import { streakMilestone } from './celebrate.svelte';

describe('streakMilestone', () => {
	it('gives the milestone crossed, once', () => {
		expect(streakMilestone(6, 7)).toBe(7);
		expect(streakMilestone(7, 8)).toBeNull();
		expect(streakMilestone(29, 30)).toBe(30);
		expect(streakMilestone(0, 100)).toBe(100);
		expect(streakMilestone(5, 3)).toBeNull();
	});
});
