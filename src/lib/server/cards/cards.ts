// Link preview cards (1200x630) for profiles, lists and works. Data must already be filtered
// for a signed-out viewer: crawlers have no session.
import type { Messages } from '../../i18n';
import { unitType, type MediaType } from '../../labels';
import { C, h, img, OG, type El } from './render';

const NBSP = String.fromCharCode(160);

export const clip = (s: string, n: number) =>
	s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;

export function poster(src: string | null, title: string, width: number, height: number): El {
	const frame = { width, height, borderRadius: 14, flexShrink: 0 };
	if (src) return img(src, { ...frame, objectFit: 'cover' });
	return h(
		{ ...frame, backgroundColor: C.surface2, padding: 14, alignItems: 'flex-end', fontSize: 18 },
		clip(title, 40)
	);
}

/** A poster with its rank in the corner (ranked lists, #78). */
export const ranked = (rank: number, el: El, size: number) =>
	h(
		{ position: 'relative' },
		el,
		h(
			{
				position: 'absolute',
				top: size * 0.3,
				left: size * 0.3,
				minWidth: size * 1.6,
				justifyContent: 'center',
				padding: `${size * 0.1}px ${size * 0.3}px`,
				borderRadius: size * 0.4,
				backgroundColor: 'rgba(18,17,20,0.85)',
				color: C.accent,
				fontFamily: 'Display',
				fontSize: size
			},
			String(rank)
		)
	);

export function avatar(src: string | null, name: string, size: number): El {
	const frame = { width: size, height: size, borderRadius: size };
	if (src) return img(src, { ...frame, objectFit: 'cover' });
	return h(
		{
			...frame,
			backgroundColor: C.accent,
			color: C.onAccent,
			alignItems: 'center',
			justifyContent: 'center',
			fontFamily: 'Display',
			fontSize: size * 0.45
		},
		(name[0] ?? '?').toUpperCase()
	);
}

/** The fonts have no ★: drawn as a shape */
export const star = (size: number, color = C.accent): El => ({
	type: 'svg',
	props: {
		width: size,
		height: size,
		viewBox: '0 0 24 24',
		children: {
			type: 'path',
			props: {
				fill: color,
				d: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z'
			}
		}
	}
});

/** A score with its star, e.g. ★ 8/10 */
export const scoreLine = (score: string, size: number) =>
	h(
		{
			alignItems: 'center',
			gap: size * 0.25,
			fontFamily: 'Display',
			fontSize: size,
			color: C.accent
		},
		star(size * 0.8),
		score
	);

export const wordmark = (size = 34) =>
	h(
		{ alignItems: 'center', gap: size * 0.3, fontFamily: 'Display', fontSize: size, color: C.ink },
		h({ width: size * 0.5, height: size * 0.5, borderRadius: size, backgroundColor: C.accent }),
		'Vulu'
	);

/** The common frame: content on top, the wordmark and the site's host at the bottom. */
function frame(host: string, ...content: El[]) {
	return h(
		{
			...OG,
			flexDirection: 'column',
			justifyContent: 'space-between',
			padding: 56,
			backgroundColor: C.bg,
			color: C.ink,
			fontFamily: 'Sans'
		},
		h({ flex: 1, gap: 48 }, ...content),
		h(
			{ justifyContent: 'space-between', alignItems: 'center', marginTop: 32 },
			wordmark(),
			h({ fontSize: 22, color: C.muted }, host)
		)
	);
}

const stat = (value: number | string, label: string, color = C.ink) =>
	h(
		{ flexDirection: 'column' },
		h({ fontFamily: 'Display', fontSize: 44, color }, String(value)),
		h({ fontSize: 20, color: C.muted }, label)
	);

export function profileCard(p: {
	t: Messages;
	host: string;
	name: string;
	username: string;
	avatar: string | null;
	followers: number;
	completed: { type: MediaType; count: number }[];
	favorites: { title: string; poster: string | null }[];
}) {
	const counts = [...p.completed].sort((a, b) => b.count - a.count).slice(0, 3);
	return frame(
		p.host,
		h(
			{ flex: 1, flexDirection: 'column', gap: 28, justifyContent: 'center' },
			h(
				{ alignItems: 'center', gap: 28 },
				avatar(p.avatar, p.name, 128),
				h(
					{ flexDirection: 'column' },
					h({ fontFamily: 'Display', fontSize: 64, lineHeight: 1 }, clip(p.name, 22)),
					h({ fontSize: 26, color: C.muted, marginTop: 8 }, `@${p.username}`)
				)
			),
			h(
				{ gap: 40 },
				...counts.map((c) => stat(c.count, p.t.cards.completed(c.type, c.count), C[c.type])),
				stat(p.followers, p.t.cards.followers(p.followers))
			)
		),
		...(p.favorites.length
			? [
					h(
						{ gap: 16, alignItems: 'center' },
						...p.favorites.slice(0, 3).map((f) => poster(f.poster, f.title, 150, 225))
					)
				]
			: [])
	);
}

export function listCard(l: {
	t: Messages;
	host: string;
	name: string;
	owner: string;
	count: number;
	isRanked: boolean;
	posters: { title: string; poster: string | null }[];
}) {
	return frame(
		l.host,
		h(
			{ width: 720, flexDirection: 'column', justifyContent: 'center', gap: 16 },
			h(
				{ fontSize: 24, color: C.accent, fontWeight: 600 },
				l.isRanked ? l.t.cards.top(l.count).toUpperCase() : l.t.cards.list
			),
			h({ fontFamily: 'Display', fontSize: 64, lineHeight: 1.05 }, clip(l.name, 50)),
			h({ fontSize: 26, color: C.muted }, l.t.cards.listBy(l.owner, l.count))
		),
		h(
			{ flexWrap: 'wrap', width: 3 * 104 + 2 * 10, gap: 10, alignContent: 'center' },
			...l.posters.slice(0, 9).map((p, i) => {
				const el = poster(p.poster, p.title, 104, 150);
				return l.isRanked ? ranked(i + 1, el, 22) : el;
			})
		)
	);
}

export function mediaCard(m: {
	t: Messages;
	host: string;
	title: string;
	type: MediaType;
	year: number | null;
	poster: string | null;
	/** Someone's entry ("@x a terminé"), or the members' average. */
	by: { name: string; verb: string; score: string | null } | null;
	average: string | null;
	ratings: number;
}) {
	const rating = m.by
		? h(
				{ flexDirection: 'column', gap: 6 },
				h({ fontSize: 30, color: C.ink, fontWeight: 600 }, `${m.by.name} ${m.by.verb}`),
				m.by.score && scoreLine(m.by.score, 72)
			)
		: m.average &&
			h(
				{ alignItems: 'baseline', gap: 16 },
				scoreLine(m.average, 72),
				h({ fontSize: 24, color: C.muted }, m.t.cards.ratings(m.ratings))
			);
	return frame(
		m.host,
		poster(m.poster, m.title, 300, 450),
		h(
			// Explicit width: without it a long title runs off the card instead of wrapping
			{ width: 740, flexDirection: 'column', justifyContent: 'center', gap: 20 },
			h(
				{ fontSize: 22, fontWeight: 600, color: C[m.type] },
				// Non-breaking spaces: satori drops plain ones around the dot
				`${m.t.type[m.type].toUpperCase()}${m.year ? `${NBSP}·${NBSP}${m.year}` : ''}`
			),
			h({ fontFamily: 'Display', fontSize: 60, lineHeight: 1.05 }, clip(m.title, 60)),
			rating
		)
	);
}

type Person = { name: string; avatar: string | null };

export function compatCard(c: {
	t: Messages;
	host: string;
	a: Person;
	b: Person;
	percent: number | null;
	verdict: string | null;
	shared: number;
	posters: { title: string; poster: string | null }[];
}) {
	return frame(
		c.host,
		h(
			{ width: 640, flexDirection: 'column', justifyContent: 'center', gap: 18 },
			h(
				{ alignItems: 'center' },
				avatar(c.a.avatar, c.a.name, 96),
				h(
					{ marginLeft: -24, borderRadius: 999, border: `6px solid ${C.bg}` },
					avatar(c.b.avatar, c.b.name, 96)
				)
			),
			h({ fontSize: 30, color: C.muted }, clip(`${c.a.name} & ${c.b.name}`, 40)),
			c.percent === null
				? h({ fontFamily: 'Display', fontSize: 56 }, c.t.cards.notEnough)
				: h(
						{ alignItems: 'baseline', gap: 18 },
						h(
							{ fontFamily: 'Display', fontSize: 140, lineHeight: 0.9, color: C.accent },
							`${c.percent} %`
						),
						h({ fontSize: 30, color: C.muted }, c.t.cards.compatible)
					),
			c.verdict && h({ fontSize: 34, fontWeight: 600 }, c.verdict)
		),
		h(
			{ flexWrap: 'wrap', width: 2 * 130 + 14, gap: 14, alignContent: 'center' },
			...c.posters.slice(0, 4).map((p) => poster(p.poster, p.title, 130, 195))
		)
	);
}

/** Yearly challenge (#81): one bar per media type with a goal. */
export function challengeCard(c: {
	t: Messages;
	host: string;
	name: string;
	avatar: string | null;
	year: number;
	goals: { type: MediaType; goal: number; done: number }[];
}) {
	const bar = (g: (typeof c.goals)[number]) =>
		h(
			{ flexDirection: 'column', gap: 8 },
			h(
				{ justifyContent: 'space-between', fontSize: 24 },
				h({ fontWeight: 600 }, c.t.typePlural[g.type]),
				h({ color: C.muted }, `${g.done} / ${g.goal}`)
			),
			h(
				{ height: 12, borderRadius: 12, backgroundColor: C.line },
				h({
					width: `${Math.min(100, (g.done / g.goal) * 100)}%`,
					height: 12,
					borderRadius: 12,
					backgroundColor: C[g.type]
				})
			)
		);
	return frame(
		c.host,
		h(
			{ flex: 1, flexDirection: 'column', justifyContent: 'center', gap: 36 },
			h(
				{ alignItems: 'center', gap: 24 },
				avatar(c.avatar, c.name, 80),
				h(
					{ flexDirection: 'column', gap: 6 },
					h(
						{ fontSize: 22, color: C.accent, fontWeight: 600 },
						c.t.challenge.title(c.year).toUpperCase()
					),
					h({ fontFamily: 'Display', fontSize: 52, lineHeight: 1 }, clip(c.name, 26))
				)
			),
			h({ flexDirection: 'column', gap: 16 }, ...c.goals.map(bar))
		)
	);
}

export const NOW = { width: 1200, height: 352 };

/** "Now watching / reading" widget (#79) for a bio, a README or a forum signature. */
export function nowCard(n: {
	t: Messages;
	host: string;
	name: string;
	username: string;
	avatar: string | null;
	items: {
		type: MediaType;
		title: string;
		poster: string | null;
		progress: number;
		total: number | null;
		/** Books by chapter (#167). */
		bookUnit?: string | null;
	}[];
}) {
	const item = (i: (typeof n.items)[number]) => {
		const unit = n.t.unit[unitType(i.type, i.bookUnit)];
		const share = i.total ? Math.min(1, i.progress / i.total) : null;
		return h(
			{ width: 336, gap: 18 },
			poster(i.poster, i.title, 120, 180),
			h(
				{ flex: 1, flexDirection: 'column', justifyContent: 'center', gap: 10 },
				h({ fontSize: 18, fontWeight: 600, color: C[i.type] }, n.t.type[i.type].toUpperCase()),
				h({ fontSize: 26, fontWeight: 600, lineHeight: 1.15 }, clip(i.title, 36)),
				unit &&
					h(
						{ fontSize: 20, color: C.muted },
						`${i.progress}${i.total ? ` / ${i.total}` : ''} ${unit}`
					),
				share !== null &&
					h(
						{ height: 8, borderRadius: 8, backgroundColor: C.line },
						h({ width: `${share * 100}%`, height: 8, borderRadius: 8, backgroundColor: C[i.type] })
					)
			)
		);
	};
	return h(
		{
			...NOW,
			flexDirection: 'column',
			gap: 28,
			padding: 44,
			backgroundColor: C.bg,
			color: C.ink,
			fontFamily: 'Sans'
		},
		h(
			{ alignItems: 'center', gap: 18 },
			avatar(n.avatar, n.name, 56),
			h(
				{ flex: 1, flexDirection: 'column' },
				h({ fontFamily: 'Display', fontSize: 30, lineHeight: 1 }, clip(n.name, 30)),
				h(
					{ fontSize: 20, color: C.muted, marginTop: 4 },
					`${n.t.cards.now} · ${n.host}/u/${n.username}`
				)
			),
			wordmark(30)
		),
		n.items.length
			? h({ gap: 32 }, ...n.items.slice(0, 3).map(item))
			: h(
					{ flex: 1, alignItems: 'center', justifyContent: 'center', fontSize: 30, color: C.muted },
					n.t.cards.nothingNow
				)
	);
}
