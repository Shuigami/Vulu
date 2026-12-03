import { describe, expect, it } from 'vitest';
import { fadeMask } from './edgefade.ts';

describe('fadeMask', () => {
	it('has no mask when everything fits', () => expect(fadeMask(0, 375, 375)).toBe(''));
	it('fades the end only at the start', () => {
		const m = fadeMask(0, 375, 474);
		expect(m).toContain('#000 0,');
		expect(m).toContain('transparent 100%');
	});
	it('fades both sides in the middle', () => {
		const m = fadeMask(50, 375, 474);
		expect(m).toContain('transparent 0');
		expect(m).toContain('transparent 100%');
	});
	it('fades the start only at the end', () =>
		expect(fadeMask(99, 375, 474)).toContain('#000 100%'));
});
