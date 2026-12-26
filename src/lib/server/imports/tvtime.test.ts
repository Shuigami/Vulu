import { randomUUID } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { withoutEpisodes, type Providers } from '../catalogue';
import { createDb } from '../db';
import { importJobs, libraryEntries, media, providerCache, users } from '../db/schema';
import type { SearchResult } from '../providers/types';
import { runImport } from './run';
import { parseTvTime, readTvTimeFiles } from './tvtime';

const SHOWS =
	'\uFEFFkey,series_name,s_id,season_number,episode_number,s_no,ep_no,created_at,is_followed,is_for_later,is_archived,is_special\n' +
	'user-series-1,Shameless (US),1,,,,,2020-01-01 10:00:00,true,false,false,\n' +
	'watch-episode-1,Shameless (US),1,1,1,,,2020-01-05 10:00:00,,,,false\n' +
	'watch-episode-1b,Shameless (US),1,1,1,,,2020-01-02 10:00:00,,,,false\n' +
	'watch-episode-2,Shameless (US),1,,,1,2,2020-02-03 10:00:00,,,,false\n' +
	'watch-episode-3,Shameless (US),1,0,1,,,2020-02-04 10:00:00,,,,true\n' +
	'rewatch-episode-1-1,Shameless (US),1,1,1,,,2021-02-03 10:00:00,,,,false\n' +
	'user-series-2,"Later, Maybe",2,,,,,2020-01-01 10:00:00,false,true,false,\n' +
	'user-series-3,Stopped,3,,,,,2020-01-01 10:00:00,true,false,true,\n' +
	'watch-episode-4,Stopped,3,1,1,,,2020-01-01 10:00:00,,,,false\n' +
	'user-series-4,Removed,4,,,,,2020-01-01 10:00:00,false,false,false,\n' +
	'tracking-stats,,,,,,,,,,,\n';
const MOVIES =
	'entity_type,type,movie_name,release_date,rewatch_count,created_at,alpha_range_key\n' +
	'movie,towatch,Le Parrain,1972-03-14 00:00:00,0,2020-01-01 10:00:00,towatch-alpha-the-godfather\n' +
	'movie,watch,Le Parrain,1972-03-14 00:00:00,1,2020-05-01 10:00:00,watch-alpha-the-godfather\n' +
	'movie,follow,Le Parrain,1972-03-14 00:00:00,0,2020-05-01 10:00:00,follow-alpha-the-godfather\n' +
	'movie,towatch,Unknown,0001-01-01 00:00:00,0,2020-05-01 10:00:00,\n' +
	'episode,watch,,,,2020-05-01 10:00:00,\n';

/** One deflated file in a folder, as the export may be zipped. */
function zipOf(name: string, text: string) {
	const data = deflateRawSync(text);
	const n = Buffer.from(name);
	const local = Buffer.alloc(30);
	local.writeUInt32LE(0x04034b50, 0);
	local.writeUInt16LE(8, 8);
	local.writeUInt16LE(n.length, 26);
	const central = Buffer.alloc(46);
	central.writeUInt32LE(0x02014b50, 0);
	central.writeUInt16LE(8, 10);
	central.writeUInt32LE(data.length, 20);
	central.writeUInt16LE(n.length, 28);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(1, 10);
	end.writeUInt32LE(30 + n.length + data.length, 16);
	return Buffer.concat([local, n, data, central, n, end]);
}

const items = () =>
	parseTvTime({ 'tracking-prod-records-v2.csv': SHOWS, 'tracking-prod-records.csv': MOVIES });

describe('TV Time export', () => {
	it('counts each show’s episodes once, without specials nor rewatches', () => {
		const byLabel = Object.fromEntries(items().map((i) => [i.label, i]));
		expect(Object.keys(byLabel)).toEqual([
			'Shameless (US)',
			'Later, Maybe',
			'Stopped',
			'Le Parrain (1972)',
			'Unknown'
		]);
		expect(byLabel['Shameless (US)']).toMatchObject({
			type: 'tv',
			search: { title: 'Shameless', year: null, tvdb: '1' },
			entry: {
				status: 'in_progress',
				progress: 2,
				startedOn: '2020-01-02',
				completedOn: '2020-02-03'
			}
		});
		expect(byLabel['Later, Maybe'].entry).toMatchObject({ status: 'planned', progress: 0 });
		expect(byLabel.Stopped.entry).toMatchObject({ status: 'paused', progress: 1 });
		expect(byLabel['Le Parrain (1972)']).toMatchObject({
			type: 'movie',
			search: { title: 'Le Parrain', alt: 'the godfather', year: 1972 },
			entry: { status: 'completed', completedOn: '2020-05-01', repeatCount: 1 }
		});
		expect(byLabel.Unknown).toMatchObject({ search: { year: null }, entry: { status: 'planned' } });
	});

	it('reads the ZIP, files in a folder included, and refuses anything else', async () => {
		const zip = zipOf('gdpr-data/tracking-prod-records-v2.csv', SHOWS);
		const files = await readTvTimeFiles([new File([zip], 'export.zip')]);
		expect(parseTvTime(files)).toHaveLength(3);
		const other = await readTvTimeFiles([new File(['a,b\n1,2\n'], 'other.csv')]);
		expect(() => parseTvTime(other)).toThrow('tvtimeNoFiles');
	});
});

// Integration: needs a migrated database (pnpm db:up && pnpm db:migrate).
describe('TV Time import in the database', () => {
	const url = process.env.DATABASE_URL;
	if (!url) throw new Error('DATABASE_URL is not set');
	const db = createDb(url);
	const run = randomUUID().slice(0, 8);
	const tvdb = String(9e8 + Math.floor(Math.random() * 9e7));
	const created: { users: string[]; media: number[] } = { users: [], media: [] };

	afterAll(async () => {
		await db.delete(users).where(inArray(users.id, created.users));
		await db.delete(media).where(inArray(media.id, created.media));
		await db.delete(providerCache).where(eq(providerCache.key, `tmdb:tvdb:${tvdb}`));
		await db.$client.end();
	});

	it('finds a show by its TVDB id, and completes a finished one seen to the end', async () => {
		const client = {
			findByTvdb: async (id: string) =>
				id === tvdb ? ({ type: 'tv', externalId: run } as SearchResult) : null,
			search: async () => [],
			get: async () => ({
				media: {
					type: 'tv',
					title: `Show ${run}`,
					status: 'finished',
					totalUnits: 2,
					runtimeMinutes: 40
				},
				titles: [],
				externalIds: [{ provider: 'tmdb', externalId: run }]
			})
		};
		const source = { name: 'tmdb', client };
		const providers = { movie: source, tv: source } as unknown as Providers;
		const [{ id: userId }] = await db
			.insert(users)
			.values({ email: `tvt-${run}@test.vulu`, username: `tvt_${run}` })
			.returning({ id: users.id });
		created.users.push(userId);
		const [job] = await db
			.insert(importJobs)
			.values({ userId, source: 'tvtime' })
			.returning({ id: importJobs.id });

		const [show] = items();
		const stats = await runImport(db, providers, {
			importId: job.id,
			userId,
			source: 'tvtime',
			items: [
				{
					...show,
					search: { ...show.search!, tvdb },
					entry: { ...show.entry, status: 'paused' }
				},
				{ ...show, label: 'Nowhere', search: { title: `Nowhere ${run}`, year: null } }
			]
		});
		expect(stats).toMatchObject({ imported: 1, unmatched: 1 });
		const [e] = await db.select().from(libraryEntries).where(eq(libraryEntries.userId, userId));
		created.media.push(e.mediaId);
		expect(e).toMatchObject({ status: 'completed', progress: 2, completedOn: '2020-02-03' });
		// Its episodes, hence their runtimes, are fetched next
		expect(await withoutEpisodes(db, userId)).toEqual([e.mediaId]);
	});
});
