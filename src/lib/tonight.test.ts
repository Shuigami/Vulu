import { expect, it } from 'vitest';
import { firstChoice } from './tonight';

it('opens on 1 h, else on the first time with something to offer', () => {
	expect(firstChoice({ 30: ['a'], 60: ['a'], 240: ['a'] })).toBe(60);
	expect(firstChoice({ 30: [], 60: [], 240: ['a'] })).toBe(240);
	expect(firstChoice({ 30: [], 60: [], 240: [] })).toBe(60);
});
