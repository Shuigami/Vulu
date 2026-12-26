import { describe, expect, it } from 'vitest';
import { byRelevance, groupVolumes, isSequel, isWellKnown, relevance, volumeOf } from './relevance';

describe('relevance', () => {
	it('ranks exact, prefix, whole word, then other matches', () => {
		expect(relevance('Frieren', 'frieren')).toBe(3);
		expect(relevance('frieren', 'Frieren: Beyond Journey’s End')).toBe(2);
		expect(relevance('frieren', 'Kleine Frieren auch im Sommer')).toBe(1);
		expect(relevance('frier', 'Frieren')).toBe(0);
		expect(relevance('amelie', 'Le Fabuleux Destin d’Amélie Poulain')).toBe(1);
	});

	it('sorts by relevance and keeps the provider order on ties', () => {
		const items = ['Kleine Frieren auch im Sommer', 'Frieren 2', 'Sousou no Frieren', 'Frieren'];
		expect(
			byRelevance(
				'frieren',
				items.map((title) => ({ title }))
			).map((i) => i.title)
		).toEqual(['Frieren', 'Frieren 2', 'Kleine Frieren auch im Sommer', 'Sousou no Frieren']);
	});

	it('puts a work before its sequels on ties', () => {
		const items = [
			'Frieren: Beyond Journey’s End Season 2',
			'Sousou no Frieren 3rd Season',
			'Frieren: Beyond Journey’s End',
			'Frieren Part 2'
		];
		expect(
			byRelevance(
				'frieren',
				items.map((title) => ({ title }))
			).map((i) => i.title)
		).toEqual([
			'Frieren: Beyond Journey’s End',
			'Frieren: Beyond Journey’s End Season 2',
			'Frieren Part 2',
			'Sousou no Frieren 3rd Season'
		]);
		expect(isSequel('Rocky II')).toBe(true);
		expect(isSequel('Part of the World')).toBe(false);
	});
});

it('tells well-known works from obscure ones, on each provider’s scale', () => {
	expect(isWellKnown({ provider: 'tmdb', votes: 2500 })).toBe(true);
	expect(isWellKnown({ provider: 'tmdb', votes: 3 })).toBe(false);
	expect(isWellKnown({ provider: 'anilist', votes: 2500 })).toBe(false);
	expect(isWellKnown({ provider: 'tmdb' })).toBe(false);
	expect(isWellKnown({ provider: null, votes: 9999 })).toBe(false);
});

describe('noisy results', () => {
	it('ranks results without a poster, then in another script, lower on ties', () => {
		const items = [
			{ title: '葬送のフリーレン 12', posterUrl: 'a.jpg' },
			{ title: 'Frieren Tome 1', posterUrl: null },
			{ title: 'Kleine Frieren auch im Sommer', posterUrl: 'b.jpg' },
			{ title: 'Sousou no Frieren', posterUrl: 'c.jpg' }
		];
		expect(byRelevance('frieren', items).map((i) => i.title)).toEqual([
			'Frieren Tome 1',
			'Kleine Frieren auch im Sommer',
			'Sousou no Frieren',
			'葬送のフリーレン 12'
		]);
	});

	it("keeps titles in the query's script on par", () => {
		const items = [{ title: '葬送のフリーレン 2' }, { title: '葬送のフリーレン 1' }];
		expect(byRelevance('葬送のフリーレン', items).map((i) => i.title)).toEqual([
			'葬送のフリーレン 2',
			'葬送のフリーレン 1'
		]);
	});
});

describe('volumes', () => {
	it('reads the series and the volume number', () => {
		expect(volumeOf('Frieren - Tome 02')).toEqual({ series: 'frieren', number: 2 });
		expect(volumeOf('Frieren Tome 1')).toEqual({ series: 'frieren', number: 1 });
		expect(volumeOf('葬送のフリーレン 12')).toEqual({ series: '葬送のフリーレン', number: 12 });
		expect(volumeOf('Dune vol. 3')).toEqual({ series: 'dune', number: 3 });
		expect(volumeOf('Blade Runner 2049')).toBeNull();
		expect(volumeOf('Dune')).toBeNull();
	});

	it('collapses the volumes of a series into its first volume with a cover', () => {
		const book = (title: string, posterUrl: string | null = null) => ({
			title,
			type: 'book',
			posterUrl
		});
		const grouped = groupVolumes([
			{ title: 'Frieren', type: 'anime', posterUrl: 'x.jpg' },
			book('葬送のフリーレン 12'),
			book('Frieren Tome 1'),
			book('葬送のフリーレン 2', 'b.jpg'),
			book('葬送のフリーレン 1'),
			book('Frieren - Tome 02', 'f.jpg'),
			book('Dune 2'),
			{ title: 'Frieren 2', type: 'manga', posterUrl: null }
		]);
		expect(grouped.map((r) => [r.title, r.volumes])).toEqual([
			['Frieren', 1],
			['葬送のフリーレン 2', 3],
			['Frieren - Tome 02', 2],
			['Dune 2', 1],
			['Frieren 2', 1]
		]);
		// The volumes in order, to browse them (#137); single results have none
		expect(grouped[1].group.map((r) => r.title)).toEqual([
			'葬送のフリーレン 1',
			'葬送のフリーレン 2',
			'葬送のフリーレン 12'
		]);
		expect(grouped[0].group).toEqual([]);
	});

	it('keeps one edition per volume number, the one with a cover', () => {
		const [row] = groupVolumes([
			{ title: 'Dune vol. 1', type: 'book', posterUrl: null },
			{ title: 'Dune vol. 2', type: 'book', posterUrl: null },
			{ title: 'Dune vol. 1', type: 'book', posterUrl: 'c.jpg' }
		]);
		expect(row.group.map((r) => r.posterUrl)).toEqual(['c.jpg', null]);
	});
});
