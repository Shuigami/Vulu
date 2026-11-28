// Recap images: link preview (1200x630) and story (1080x1920), plus their teasers before the
// release, drawn without any data.
import type { Messages } from '../../i18n';
import { MEDIA_TYPES } from '../../labels';
import type { YearRecap } from '../recap';
import { clip, poster, star, wordmark } from './cards';
import { C, h, OG, STORY, type El } from './render';

type Size = { width: number; height: number };

const big = (text: string | number, size: number, color = C.ink) =>
	h({ fontFamily: 'Display', fontSize: size, lineHeight: 0.95, color }, String(text));
const label = (text: string, size: number, color = C.muted) =>
	h({ fontSize: size, color, fontWeight: 600, letterSpacing: 2 }, text.toUpperCase());

function page(size: Size, footer: string, ...content: El[]) {
	const pad = size === STORY ? 80 : 56;
	return h(
		{
			...size,
			flexDirection: 'column',
			justifyContent: 'space-between',
			padding: pad,
			backgroundColor: C.bg,
			color: C.ink,
			fontFamily: 'Sans'
		},
		...content,
		h(
			{ justifyContent: 'space-between', alignItems: 'center' },
			wordmark(size === STORY ? 44 : 34),
			h({ fontSize: size === STORY ? 28 : 22, color: C.muted }, footer)
		)
	);
}

const mystery = (width: number, height: number) =>
	h(
		{
			width,
			height,
			borderRadius: 18,
			backgroundColor: C.surface2,
			alignItems: 'center',
			justifyContent: 'center'
		},
		big('?', width * 0.45, C.muted)
	);

/** Before the release: the date and question marks, nothing about anyone. */
export function recapTeaser(o: {
	t: Messages;
	year: number;
	release: string;
	footer: string;
	story: boolean;
}) {
	const size = o.story ? STORY : OG;
	const title = h(
		{ flexDirection: 'column', gap: o.story ? 28 : 16 },
		label(o.t.cards.soon, o.story ? 34 : 24, C.accent),
		big(o.t.cards.recap, o.story ? 200 : 120),
		big(o.year, o.story ? 200 : 120, C.accent),
		h({ fontSize: o.story ? 44 : 30, marginTop: 12 }, o.t.cards.on(o.release))
	);
	const cards = o.story
		? h(
				{ gap: 24, justifyContent: 'center' },
				mystery(280, 420),
				mystery(280, 420),
				mystery(280, 420)
			)
		: h({ gap: 16, alignItems: 'center' }, mystery(150, 225), mystery(150, 225), mystery(150, 225));
	return o.story
		? page(size, o.footer, title, cards)
		: page(
				size,
				o.footer,
				h({ flex: 1, justifyContent: 'space-between', alignItems: 'center' }, title, cards)
			);
}

type Posters = { title: string; poster: string | null }[];

const completedLine = (r: YearRecap, tr: Messages, size: number) =>
	h(
		{ gap: size * 1.4, flexWrap: 'wrap' },
		...MEDIA_TYPES.filter((t) => r.completed[t])
			.slice(0, 4)
			.map((t) =>
				h(
					{ flexDirection: 'column' },
					big(r.completed[t], size * 1.8, C[t]),
					h({ fontSize: size * 0.75, color: C.muted }, tr.typePlural[t].toLowerCase())
				)
			)
	);

const verdict = (r: YearRecap, t: Messages, size: number) =>
	r.personality &&
	h(
		{
			flexDirection: 'column',
			gap: size * 0.3,
			padding: size,
			borderRadius: size,
			backgroundColor: C.accent,
			color: C.onAccent
		},
		h({ fontSize: size * 0.55, fontWeight: 600, letterSpacing: 2 }, t.cards.verdict),
		big(t.recap.personalities[r.personality].title, size * 1.6, C.onAccent),
		h({ fontSize: size * 0.7 }, t.recap.personalities[r.personality].text)
	);

const fiveStars = (count: number, t: Messages, size: number) =>
	h(
		{ alignItems: 'center', gap: size * 0.5 },
		h({ gap: size * 0.12 }, ...Array.from({ length: 5 }, () => star(size, C.accent))),
		label(t.cards.fiveStars(count), size)
	);

export function recapCard(o: {
	t: Messages;
	recap: YearRecap;
	name: string;
	footer: string;
	/** The posters are the year's perfect scores, not the top 3 */
	stars?: boolean;
	posters: Posters;
}) {
	const r = o.recap;
	return page(
		OG,
		o.footer,
		h(
			{ flex: 1, justifyContent: 'space-between', gap: 40 },
			h(
				{ flexDirection: 'column', gap: 18, width: 640 },
				label(o.t.cards.recapYear(r.year), 24, C.accent),
				big(clip(o.name, 22), 64),
				h(
					{ alignItems: 'baseline', gap: 14 },
					big(r.hours, 96, C.accent),
					h({ fontSize: 30, color: C.muted }, o.t.cards.hours)
				),
				r.personality &&
					h(
						{ fontSize: 30, fontWeight: 600 },
						o.t.cards.verdictLine(o.t.recap.personalities[r.personality].title)
					)
			),
			o.stars
				? h(
						{ flexDirection: 'column', gap: 16, width: 384 },
						fiveStars(r.favoritesCount, o.t, 22),
						h(
							{ gap: 12, flexWrap: 'wrap' },
							...o.posters.slice(0, 6).map((p) => poster(p.poster, p.title, 120, 180))
						)
					)
				: h(
						{ gap: 14, alignItems: 'center' },
						...o.posters.slice(0, 3).map((p) => poster(p.poster, p.title, 150, 225))
					)
		)
	);
}

export function recapStory(o: {
	t: Messages;
	recap: YearRecap;
	name: string;
	footer: string;
	/** The posters are the year's perfect scores, not the top 5 */
	stars?: boolean;
	posters: Posters;
}) {
	const r = o.recap;
	const posters = o.stars
		? h(
				{ flexDirection: 'column', gap: 24 },
				fiveStars(r.favoritesCount, o.t, 30),
				// Six per row, as many rows as the posters fill (up to three)
				h(
					{ gap: 14, flexWrap: 'wrap' },
					...o.posters.map((p) => poster(p.poster, p.title, 140, 210))
				)
			)
		: h(
				{ flexDirection: 'column', gap: 24 },
				label(o.t.cards.top(o.posters.length), 30),
				h({ gap: 14 }, ...o.posters.slice(0, 5).map((p) => poster(p.poster, p.title, 176, 264)))
			);
	return page(
		STORY,
		o.footer,
		h(
			{ flexDirection: 'column', gap: 26 },
			label(o.t.cards.recapYear(r.year), 34, C.accent),
			big(clip(o.name, 18), 110),
			h(
				{ alignItems: 'baseline', gap: 20, marginTop: 20 },
				big(r.hours, 200, C.accent),
				h({ fontSize: 48, color: C.muted }, o.t.cards.hours)
			),
			completedLine(r, o.t, 34)
		),
		o.posters.length ? posters : h({}),
		verdict(r, o.t, 44) || h({})
	);
}
