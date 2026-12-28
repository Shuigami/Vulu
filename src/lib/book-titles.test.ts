import { describe, expect, it } from 'vitest';
import {
	hasAuthor,
	isbn13,
	isSeveral,
	parseTitle,
	seriesKey,
	surnameOf,
	titleKey
} from './book-titles';

describe('parseTitle', () => {
	it.each([
		['Sorceleur, T2', "L'Épée de la providence", "L'Épée de la providence", 'Sorceleur', 2],
		[
			'La Saga du Sorceleur T03 Le Baptême du feu',
			null,
			'Le Baptême du feu',
			'La Saga du Sorceleur',
			3
		],
		['Le Sorceleur', 'Livre I - Le dernier voeu', 'Le dernier voeu', 'Le Sorceleur', 1],
		['Wiedzmin. Tom 2. Miecz przeznaczenia', null, 'Miecz przeznaczenia', 'Wiedzmin', 2],
		["L'Assassin royal, tome IV", 'Le Poison', 'Le Poison', "L'Assassin royal", 4],
		["L'Assassin Royal - 13 - Adieux", null, 'Adieux', "L'Assassin Royal", 13],
		// No title of its own: the whole stays
		['Frieren - Tome 02', null, 'Frieren - Tome 02', 'Frieren', 2]
	])('%s / %s', (title, subtitle, own, name, number) => {
		expect(parseTitle(title, subtitle)).toEqual({ title: own, series: { name, number } });
	});

	it.each([
		'1984',
		'Fahrenheit 451',
		'Catch-22',
		'The Book I Read',
		'Le Sorceleur - Livres 5 et 6'
	])('%s is a title, not a volume', (title) =>
		expect(parseTitle(title)).toEqual({ title, series: null })
	);
});

it('compares titles, series and authors across spellings', () => {
	expect(titleKey('Le Dernier Vœu')).toBe(titleKey('le dernier voeu'));
	expect(titleKey('The Last Wish')).toBe('last wish');
	expect(seriesKey('La saga du Sorceleur')).toBe(seriesKey('Le sorceleur'));
	expect(hasAuthor(['Andrzej Sapkowski'], 'Sapkowski')).toBe(true);
	expect(hasAuthor(['Le Guin, Ursula K.'], 'Le Guin')).toBe(true);
	expect(hasAuthor(['Andrzej Sapkowski'], '')).toBe(false);
	expect(surnameOf('Sapkowski, Andrzej')).toBe('Sapkowski');
	expect(isSeveral('Witcher Series 7 Books Collection Set')).toBe(true);
	expect(isSeveral("L'épée de la providence")).toBe(false);
});

it('reads ISBN-10 and 13 and checks their digit', () => {
	expect(isbn13('978-2-8112-0507-2')).toBe('9782811205072');
	expect(isbn13('2811205071')).toBe('9782811205072');
	expect(isbn13('9782811205073')).toBeNull();
	expect(isbn13('sorceleur')).toBeNull();
});
