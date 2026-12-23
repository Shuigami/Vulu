import { expect, it } from 'vitest';
import { drawEan13, readEan13 } from './ean13';

const ISBN = '9782811205072';
/** A photographed line: scaled, blurred, unevenly lit, noisy (a fixed sequence). */
function photo(code: string, { unit = 3.3, blur = 1, noise = 6, margin = 60 } = {}) {
	const bars = drawEan13(code);
	const width = Math.round(bars.length * unit + margin * 2);
	const sharp = Array.from({ length: width }, (_, x) => {
		const dark = bars[Math.floor((x - margin) / unit)] === '1';
		return (dark ? 50 : 200) + (x / width) * 40;
	});
	let seed = 1;
	return sharp.map((_, x) => {
		const near = sharp.slice(Math.max(0, x - blur), x + blur + 1);
		seed = (seed * 16807) % 2147483647;
		return near.reduce((a, b) => a + b, 0) / near.length + ((seed % 100) / 50 - 1) * noise;
	});
}

it('draws 95 stripes, the guards at both ends and in the middle', () => {
	const bars = drawEan13(ISBN);
	expect(bars).toHaveLength(95);
	expect(bars).toMatch(/^101[01]{42}01010[01]{42}101$/);
});

it.each([
	['large', { unit: 5 }],
	['small', { unit: 2.2, blur: 1 }],
	['blurred', { unit: 4, blur: 2 }],
	['noisy', { unit: 3, noise: 14 }]
])('reads a %s photo, in both directions', (_, o) => {
	expect(readEan13(photo(ISBN, o))).toBe(ISBN);
	expect(readEan13(photo(ISBN, o).reverse())).toBe(ISBN);
	expect(readEan13(photo('9791032702888', o))).toBe('9791032702888');
});

it('reads nothing where there is no code, or a damaged one', () => {
	expect(readEan13(new Array(600).fill(120))).toBeNull();
	const line = photo(ISBN);
	expect(readEan13(line.slice(0, 200))).toBeNull();
	for (let x = 150; x < 200; x++) line[x] = 200;
	expect(readEan13(line)).toBeNull();
});
