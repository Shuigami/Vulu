import { describe, expect, it } from 'vitest';
import { whatsNext } from './whats-next';

const work = (over: object) => ({
	relation: 'sequel',
	status: null as string | null,
	releaseDate: '2015-01-01',
	...over
});

describe('what to go on with once a work is finished', () => {
	it('keeps sequels and the later parts of a saga, not finished or dropped', () => {
		const list = [
			work({ id: 'sequel' }),
			work({ id: 'planned', status: 'planned' }),
			work({ id: 'done', status: 'completed' }),
			work({ id: 'dropped', status: 'dropped' }),
			work({ id: 'prequel', relation: 'prequel' }),
			work({ id: 'part 1', relation: 'collection', releaseDate: '2001-01-01' }),
			work({ id: 'part 3', relation: 'collection' })
		];
		expect(whatsNext(list, '2010-01-01').map((w) => (w as unknown as { id: string }).id)).toEqual([
			'sequel',
			'planned',
			'part 3'
		]);
	});
});
