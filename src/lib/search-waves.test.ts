import { describe, expect, it } from 'vitest';
import { bestOf } from './relevance';
import { remoteWaves } from './search-waves';

describe('providers asked while typing', () => {
	it('asks TMDB at the first pause, then the slower ones once typing has stopped', () => {
		const [first, second] = remoteWaves(null, 0);
		expect(first.types).toEqual(['movie', 'tv']);
		expect(second.types).toEqual(['anime', 'book']);
		expect(second.after).toBeGreaterThan(first.after);
	});

	it('asks only the type picked', () => {
		expect(remoteWaves('manga', 0).map((w) => w.types)).toEqual([['manga']]);
	});

	it('asks nobody when the catalogue has enough', () => {
		expect(remoteWaves(null, 5)).toEqual([]);
	});
});

describe('the few provider results suggested', () => {
	const r = (title: string, votes = 0) => ({ title, votes, provider: 'tmdb', posterUrl: 'p' });

	it('keeps those that answer the query or that many people know', () => {
		const list = [r('Bad Breaking'), r('Breaking Bad', 9000), r('El Camino: A Breaking Bad Movie')];
		expect(bestOf('breaking bad', list, 3).map((x) => x.title)).toEqual([
			'Breaking Bad',
			'El Camino: A Breaking Bad Movie'
		]);
		// Half a word typed matches no title: the known ones stay
		expect(bestOf('breaking ba', list, 3).map((x) => x.title)).toEqual(['Breaking Bad']);
	});

	it('puts the known work first, whatever its title in French', () => {
		const list = [
			r('The Wire'),
			{ ...r('Zone hostile', 5000), originalTitle: 'Outside the Wire' },
			{ ...r('Sur écoute', 2500), originalTitle: 'The Wire' },
			{ ...r('Autre chose'), originalTitle: 'The Wire' }
		];
		expect(bestOf('the wire', list, 3).map((x) => x.title)).toEqual([
			'Sur écoute',
			'Zone hostile',
			'The Wire'
		]);
	});

	it('falls back on the provider’s first ones', () => {
		expect(bestOf('chihiro', [r('A'), r('B'), r('C')], 2).map((x) => x.title)).toEqual(['A', 'B']);
	});
});
