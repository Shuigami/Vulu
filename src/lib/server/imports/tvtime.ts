// TV Time data export (GDPR request, a ZIP of CSV files). Shows carry their TVDB id, movies only
// a name (in the account's language) and a release date. No official format: columns follow what
// the community's exporters read, hence the fallbacks.
import { parseCsv } from './goodreads';
import { readExportFiles } from './letterboxd';
import { ImportError, type ImportedEntry, type ImportItem } from './types';

const SHOWS = 'tracking-prod-records-v2.csv';
const MOVIES = 'tracking-prod-records.csv';
type TvTimeFiles = { [SHOWS]?: string; [MOVIES]?: string };

/** The export ZIP (its files may sit in a folder), or the two CSV files themselves. */
export const readTvTimeFiles = (uploads: File[]): Promise<TvTimeFiles> =>
	readExportFiles(uploads, [SHOWS, MOVIES] as const, true);

const day = (v: string | undefined) => /^(?!0001)\d{4}-\d{2}-\d{2}/.exec(v ?? '')?.[0] ?? null;

function rows(text: string | undefined): Record<string, string>[] {
	if (!text) return [];
	const [header = [], ...data] = parseCsv(text.replace(/^\uFEFF/, ''));
	return data.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i]?.trim() ?? ''])));
}

const entry = (e: Partial<ImportedEntry>): ImportedEntry => ({
	status: 'planned',
	progress: 0,
	progressSecondary: 0,
	score: null,
	startedOn: null,
	completedOn: null,
	repeatCount: 0,
	review: null,
	notes: null,
	...e
});

function shows(text: string | undefined): ImportItem[] {
	type Show = { name: string; tvdb?: string; listed: boolean; stopped: boolean };
	const found = new Map<string, Show & { episodes: Map<string, string | null> }>();
	for (const r of rows(text)) {
		const followed = r.key?.startsWith('user-series');
		// The other rows are rewatches and totals
		if (!followed && !r.key?.startsWith('watch-episode')) continue;
		const id = r.s_id || r.series_name;
		if (!id) continue;
		const show = found.get(id) ?? {
			name: '',
			tvdb: /^\d+$/.test(r.s_id ?? '') ? r.s_id : undefined,
			listed: false,
			stopped: false,
			episodes: new Map()
		};
		found.set(id, show);
		show.name ||= r.series_name;
		if (followed) {
			show.listed = r.is_followed !== 'false' || r.is_for_later === 'true';
			show.stopped = r.is_archived === 'true' || r.is_followed === 'false';
			continue;
		}
		const season = Number(r.season_number || r.s_no);
		const number = Number(r.episode_number || r.ep_no);
		// Season 0: specials do not count in the progress
		if (!(season > 0) || !(number > 0) || r.is_special === 'true') continue;
		const key = `${season}x${number}`;
		const seen = day(r.created_at);
		const known = show.episodes.get(key);
		if (!show.episodes.has(key) || (seen && known && seen < known)) show.episodes.set(key, seen);
	}
	return [...found.values()]
		.filter((s) => (s.name || s.tvdb) && (s.listed || s.episodes.size))
		.map((s) => {
			// TVDB tells namesakes apart in the title: "Shameless (US)", "Doctor Who (2005)"
			const [, title, mark] = /^(.+?)\s*\((\d{4}|[A-Z]{2})\)$/.exec(s.name) ?? [null, s.name, ''];
			const days = [...s.episodes.values()].filter((d) => d !== null).sort();
			return {
				label: s.name || `TVDB ${s.tvdb}`,
				type: 'tv' as const,
				search: { title, year: Number(mark) || null, tvdb: s.tvdb },
				entry: entry({
					status: !s.episodes.size ? 'planned' : s.stopped ? 'paused' : 'in_progress',
					progress: s.episodes.size,
					startedOn: days[0] ?? null,
					// The last day seen dates the journal (saveImportedEntry)
					completedOn: days.at(-1) ?? null
				})
			};
		});
}

function movies(text: string | undefined): ImportItem[] {
	const found = new Map<string, ImportItem>();
	for (const r of rows(text)) {
		const watched = r.type === 'watch';
		if (r.entity_type !== 'movie' || !r.movie_name || (!watched && r.type !== 'towatch')) continue;
		const year = Number(day(r.release_date)?.slice(0, 4)) || null;
		const key = `${r.movie_name.toLowerCase()}|${year}`;
		// Seen wins over the watchlist
		if (!watched && found.has(key)) continue;
		// The English title, only kept as a slug: "watch-alpha-the-godfather"
		const slug = /-alpha-(.+)$/.exec(r.alpha_range_key ?? '')?.[1];
		found.set(key, {
			label: year ? `${r.movie_name} (${year})` : r.movie_name,
			type: 'movie',
			search: { title: r.movie_name, alt: slug?.replaceAll('-', ' '), year },
			entry: entry(
				watched
					? {
							status: 'completed',
							completedOn: day(r.created_at),
							repeatCount: Math.max(0, Math.floor(Number(r.rewatch_count)) || 0)
						}
					: {}
			)
		});
	}
	return [...found.values()];
}

/** Turns the export into import rows; throws an ImportError when neither file is there. */
export function parseTvTime(files: TvTimeFiles): ImportItem[] {
	if (!files[SHOWS] && !files[MOVIES]) throw new ImportError('tvtimeNoFiles');
	return [...shows(files[SHOWS]), ...movies(files[MOVIES])];
}
