import { expect, it } from 'vitest';
import { growShelf } from './grow-shelf';

const w = (externalId: string, mediaId: number | null = null) => ({
	provider: 'tmdb',
	externalId,
	mediaId
});
const ids = (list: { externalId: string }[]) => list.map((x) => x.externalId).join('');

it('orders by list while nothing was seen, and leaves seen works in place', () => {
	const late = [w('d'), w('e')];
	const first = growShelf([], 0, [null, [w('a'), w('b'), w('c')]]);
	expect(ids(first)).toBe('abc');
	expect(ids(growShelf(first, 0, [late, first]))).toBe('deabc');
	expect(ids(growShelf(first, 2, [late, first]))).toBe('abdec');
});

it('shows a work once, by provider id or catalogue id, up to the limit', () => {
	expect(
		ids(
			growShelf([], 0, [
				[w('a', 1), w('b', 1)],
				[w('a', 1), w('c'), w('d')]
			])
		)
	).toBe('acd');
	expect(ids(growShelf([], 0, [[w('a'), w('b'), w('c')]], 2))).toBe('ab');
});
