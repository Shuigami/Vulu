import { describe, expect, it } from 'vitest';
import { fadeWidths } from './edgefade.ts';

describe('fadeWidths', () => {
	it('has no fade when everything fits', () =>
		expect(fadeWidths(0, 375, 375)).toEqual({ start: 0, end: 0 }));
	it('fades the end only at the start', () =>
		expect(fadeWidths(0, 375, 474)).toEqual({ start: 0, end: 48 }));
	it('fades both sides in the middle', () =>
		expect(fadeWidths(50, 375, 474)).toEqual({ start: 40, end: 48 }));
	it('fades the start only at the end', () =>
		expect(fadeWidths(99, 375, 474)).toEqual({ start: 40, end: 0 }));
});
