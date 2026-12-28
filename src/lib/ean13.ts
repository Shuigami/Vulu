// Reads the EAN-13 bar code of a book from one line of an image. iOS has no BarcodeDetector, and
// this is all a library would be used for.

/** Widths of the four stripes of each digit, for the left (odd) and right codes. */
const ODD = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map(
	(s) => [...s].map(Number)
);
/** Even parity: the same widths backwards. */
const EVEN = ODD.map((w) => [...w].reverse());
/** The first digit is written in the parities of the six on the left (1 = even). */
const PARITY = [
	0b000000, 0b001011, 0b001101, 0b001110, 0b010011, 0b011001, 0b011100, 0b010101, 0b010110, 0b011010
];

/** Where the line crosses between dark and light, to a fraction of a pixel. */
function edges(line: ArrayLike<number>) {
	const n = line.length;
	// Light varies along the line: the threshold is halfway between the extremes nearby
	const reach = Math.max(8, Math.round(n / 24));
	const out: number[] = [];
	let dark = false;
	for (let i = 1; i < n; i++) {
		let [lo, hi] = [255, 0];
		for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) {
			if (line[j] < lo) lo = line[j];
			if (line[j] > hi) hi = line[j];
		}
		if (hi - lo < 24) continue;
		const mid = (lo + hi) / 2;
		const isDark = line[i] < mid;
		if (isDark === dark) continue;
		const step = line[i - 1] - line[i];
		out.push(step ? i - 1 + Math.min(1, Math.max(0, (line[i - 1] - mid) / step)) : i);
		dark = isDark;
	}
	return out;
}

/** The digit whose widths fit best, and whether it is written in even parity; null when none does. */
function digit(widths: number[], codes: number[][][]) {
	const unit = widths.reduce((a, b) => a + b, 0) / 7;
	let [best, second, value, set] = [Infinity, Infinity, -1, 0];
	codes.forEach((list, s) =>
		list.forEach((code, d) => {
			const off = code.reduce((sum, w, i) => sum + Math.abs(widths[i] / unit - w), 0);
			if (off < best) [second, best, value, set] = [best, off, d, s];
			else if (off < second) second = off;
		})
	);
	return best < 1.8 && second - best > 0.15 ? { value, set } : null;
}

function readFrom(at: number[], i: number): string | null {
	// 3 stripes, 6 digits of 4, 5 in the middle, 6 digits of 4, 3: 59 stripes, 60 edges
	const w = at.slice(i, i + 60).map((x, k, all) => (all[k + 1] ?? x) - x);
	const unit = (at[i + 59] - at[i]) / 95;
	const guard = (from: number, n: number) =>
		w.slice(from, from + n).every((x) => x > unit * 0.35 && x < unit * 1.9);
	if (unit <= 0 || !guard(0, 3) || !guard(27, 5) || !guard(56, 3)) return null;
	let [digits, parity] = ['', 0];
	for (let k = 0; k < 6; k++) {
		const d = digit(w.slice(3 + k * 4, 7 + k * 4), [ODD, EVEN]);
		if (!d) return null;
		digits += d.value;
		parity = (parity << 1) | d.set;
	}
	for (let k = 0; k < 6; k++) {
		const d = digit(w.slice(32 + k * 4, 36 + k * 4), [ODD]);
		if (!d) return null;
		digits += d.value;
	}
	const first = PARITY.indexOf(parity);
	if (first < 0) return null;
	const code = first + digits;
	const sum = [...code].reduce((s, c, k) => s + Number(c) * (k % 2 ? 3 : 1), 0);
	return sum % 10 === 0 ? code : null;
}

/** The EAN-13 a line of grey levels crosses, in either direction; null when it reads none. */
export function readEan13(line: ArrayLike<number>): string | null {
	const forward = edges(line);
	const last = line.length - 1;
	const lists = [forward, forward.map((x) => last - x).reverse()];
	for (const [r, at] of lists.entries()) {
		// Edges alternate, the first one entering a dark stripe; backwards, that depends on the count
		const start = r && at.length % 2 ? 1 : 0;
		for (let i = start; i + 60 <= at.length; i += 2) {
			const code = readFrom(at, i);
			if (code) return code;
		}
	}
	return null;
}

/** The stripes of a code, 1 = dark: for the tests. */
export function drawEan13(code: string) {
	const stripes = (widths: number[], dark: number) =>
		widths.map((w, i) => String((i + dark) % 2).repeat(w)).join('');
	const parity = PARITY[Number(code[0])];
	const left = [...code.slice(1, 7)].map((d, i) =>
		stripes((parity >> (5 - i)) & 1 ? EVEN[Number(d)] : ODD[Number(d)], 0)
	);
	const right = [...code.slice(7)].map((d) => stripes(ODD[Number(d)], 1));
	return `101${left.join('')}01010${right.join('')}101`;
}
