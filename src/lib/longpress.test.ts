import { describe, expect, it } from 'vitest';
import { wasScroll } from './longpress.ts';

describe('wasScroll', () => {
	const still = { moved: 2, scrolled: false, glidingFor: Infinity };
	it('keeps a still tap a tap', () => expect(wasScroll(still)).toBe(false));
	it('swallows a moved finger', () => expect(wasScroll({ ...still, moved: 14 })).toBe(true));
	it('swallows a gesture that scrolled the row', () =>
		expect(wasScroll({ ...still, scrolled: true })).toBe(true));
	it('swallows a tap that stops a gliding row', () =>
		expect(wasScroll({ ...still, glidingFor: 30 })).toBe(true));
});
