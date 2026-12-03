// Story images (1080x1920, #93) for profiles, lists, compatibility and someone's entry on a work.
// Same data as the link previews in cards.ts, stacked for a phone screen.
import type { Messages } from '../../i18n';
import type { MediaType } from '../../labels';
import { avatar, clip, poster, ranked, scoreLine, wordmark } from './cards';
import { C, h, STORY, type El } from './render';

type Posters = { title: string; poster: string | null }[];

const big = (text: string | number, size: number, color = C.ink) =>
	h({ fontFamily: 'Display', fontSize: size, lineHeight: 1, color }, String(text));
const label = (text: string, color = C.accent) =>
	h({ fontSize: 34, color, fontWeight: 600, letterSpacing: 2 }, text.toUpperCase());

/** Content centred in the frame, the wordmark and the page's address at the bottom. */
function story(footer: string, ...content: (El | null | false | '')[]) {
	return h(
		{
			...STORY,
			flexDirection: 'column',
			justifyContent: 'space-between',
			padding: 80,
			backgroundColor: C.bg,
			color: C.ink,
			fontFamily: 'Sans'
		},
		h({ flex: 1, flexDirection: 'column', justifyContent: 'center', gap: 64 }, ...content),
		h(
			{ justifyContent: 'space-between', alignItems: 'center', marginTop: 48 },
			wordmark(44),
			h({ fontSize: 28, color: C.muted }, clip(footer, 40))
		)
	);
}

const stat = (value: number, text: string, color = C.ink) =>
	h({ flexDirection: 'column' }, big(value, 96, color), h({ fontSize: 32, color: C.muted }, text));

// Three per row: 3 x 293 + 2 gaps fill the 920 px inside the padding; four with 215
const grid = (posters: Posters, width = 293, ranks = false) =>
	h(
		{ flexWrap: 'wrap', gap: 20 },
		...posters.map((p, i) => {
			const el = poster(p.poster, p.title, width, width * 1.5);
			return ranks ? ranked(i + 1, el, width / 7) : el;
		})
	);

export function profileStory(p: {
	t: Messages;
	footer: string;
	name: string;
	username: string;
	avatar: string | null;
	followers: number;
	completed: { type: MediaType; count: number }[];
	favorites: Posters;
}) {
	const counts = [...p.completed].sort((a, b) => b.count - a.count).slice(0, 3);
	return story(
		p.footer,
		h(
			{ flexDirection: 'column', gap: 28 },
			avatar(p.avatar, p.name, 200),
			big(clip(p.name, 18), 110),
			h({ fontSize: 40, color: C.muted }, `@${p.username}`)
		),
		h(
			{ gap: 56, flexWrap: 'wrap' },
			...counts.map((c) => stat(c.count, p.t.cards.completed(c.type, c.count), C[c.type])),
			stat(p.followers, p.t.cards.followers(p.followers))
		),
		p.favorites.length > 0 && grid(p.favorites.slice(0, 3))
	);
}

export function listStory(l: {
	t: Messages;
	footer: string;
	name: string;
	owner: string;
	count: number;
	isRanked: boolean;
	posters: Posters;
}) {
	// A top 10 (#78) needs more room: four per row, up to twelve
	const many = l.isRanked && l.posters.length > 6;
	return story(
		l.footer,
		h(
			{ flexDirection: 'column', gap: 24 },
			label(l.isRanked ? l.t.cards.top(l.count) : l.t.cards.list),
			big(clip(l.name, 60), many ? 80 : 100),
			h({ fontSize: 40, color: C.muted }, l.t.cards.listBy(l.owner, l.count))
		),
		l.posters.length > 0 &&
			(many
				? grid(l.posters.slice(0, 12), 215, true)
				: grid(l.posters.slice(0, 6), 293, l.isRanked))
	);
}

type Person = { name: string; avatar: string | null };

export function compatStory(c: {
	t: Messages;
	footer: string;
	a: Person;
	b: Person;
	percent: number | null;
	verdict: string | null;
	posters: Posters;
}) {
	return story(
		c.footer,
		h(
			{ flexDirection: 'column', gap: 32 },
			h(
				{ alignItems: 'center' },
				avatar(c.a.avatar, c.a.name, 180),
				h(
					{ marginLeft: -44, borderRadius: 999, border: `10px solid ${C.bg}` },
					avatar(c.b.avatar, c.b.name, 180)
				)
			),
			h({ fontSize: 48, color: C.muted }, clip(`${c.a.name} & ${c.b.name}`, 36)),
			c.percent === null
				? big(c.t.cards.notEnough, 90)
				: h(
						{ flexDirection: 'column' },
						big(`${c.percent} %`, 260, C.accent),
						h({ fontSize: 48, color: C.muted }, c.t.cards.compatible)
					),
			c.verdict && h({ fontSize: 56, fontWeight: 600 }, c.verdict)
		),
		c.posters.length > 0 && grid(c.posters.slice(0, 3))
	);
}

/** "I finished X": a member's entry, or the work with its members' average. */
export function mediaStory(m: {
	t: Messages;
	footer: string;
	title: string;
	type: MediaType;
	year: number | null;
	poster: string | null;
	by: { name: string; verb: string; score: string | null } | null;
	average: string | null;
	ratings: number;
}) {
	return story(
		m.footer,
		m.by && h({ fontSize: 48, fontWeight: 600 }, `${m.by.name} ${m.by.verb}`),
		poster(m.poster, m.title, 600, 900),
		h(
			{ flexDirection: 'column', gap: 24 },
			h(
				{ fontSize: 32, fontWeight: 600, color: C[m.type] },
				`${m.t.type[m.type].toUpperCase()}${m.year ? `${String.fromCharCode(160)}·${String.fromCharCode(160)}${m.year}` : ''}`
			),
			big(clip(m.title, 60), 90),
			m.by
				? m.by.score && scoreLine(m.by.score, 110)
				: m.average &&
						h(
							{ alignItems: 'baseline', gap: 24 },
							scoreLine(m.average, 110),
							h({ fontSize: 36, color: C.muted }, m.t.cards.ratings(m.ratings))
						)
		)
	);
}
