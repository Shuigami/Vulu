import { Resvg } from '@resvg/resvg-js';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { media } from './db/schema.ts';

/**
 * Ambient colour of a work (#132), from its poster: worker only (it fetches provider content).
 * The smallest thumbnail the CDN offers is drawn at 8x12 by resvg (already used for the cards:
 * JPEG, PNG and WebP, no image library), then the vivid pixels are averaged. Kept in
 * `media.extra.color`, with the poster it came from in `extra.colorOf` (a new poster, a new colour).
 */
const W = 8;
const H = 12;
const MAX_BYTES = 300_000;

/** The CDN's smallest size of a poster URL (TMDB w92, AniList medium, Open Library S). */
export function thumbnailUrl(url: string) {
	return url
		.replace(/(image\.tmdb\.org\/t\/p\/)w\d+\//, '$1w92/')
		.replace(/(\/cover\/)(?:extraLarge|large)\//, '$1medium/')
		.replace(
			/(covers\.openlibrary\.org\/b\/\w+\/[\w-]+)-[LM]\.jpg(\?default=false)?$/,
			'$1-S.jpg$2'
		);
}

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/**
 * The colour of RGBA pixels: each one weighs by its saturation (greys and near black or white
 * count little), so a poster's dominant hue wins over its background. Null when nothing is opaque.
 */
export function pickColor(pixels: Uint8Array | Buffer) {
	let r = 0;
	let g = 0;
	let b = 0;
	let total = 0;
	for (let i = 0; i < pixels.length; i += 4) {
		if (pixels[i + 3] < 128) continue;
		const [pr, pg, pb] = [pixels[i], pixels[i + 1], pixels[i + 2]];
		const max = Math.max(pr, pg, pb);
		const min = Math.min(pr, pg, pb);
		const light = (max + min) / 510;
		const saturation = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));
		const w = 0.05 + saturation * (1 - Math.abs(light - 0.5) * 1.6);
		r += pr * w;
		g += pg * w;
		b += pb * w;
		total += w;
	}
	return total ? `#${hex(r / total)}${hex(g / total)}${hex(b / total)}` : null;
}

/** The colour of an image's bytes, or null if resvg cannot read it. */
export function imageColor(bytes: Uint8Array, mime: string) {
	const data = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><image href="${data}" width="${W}" height="${H}" preserveAspectRatio="none"/></svg>`;
	try {
		return pickColor(new Resvg(svg).render().pixels);
	} catch {
		return null;
	}
}

const MIME = /^image\/(jpeg|png|webp)\b/;

/** Fetches the poster's thumbnail and gives its colour; null on any failure. */
export async function posterColor(url: string, fetchFn: typeof fetch = fetch) {
	try {
		const res = await fetchFn(thumbnailUrl(url), { signal: AbortSignal.timeout(8000) });
		const mime = res.headers.get('content-type') ?? '';
		if (!res.ok || !MIME.test(mime)) return null;
		const bytes = new Uint8Array(await res.arrayBuffer());
		return bytes.length > MAX_BYTES ? null : imageColor(bytes, mime.split(';')[0]);
	} catch {
		return null;
	}
}

/** Computes a work's colour when its poster has none yet (or changed). */
export async function updateColor(db: Db, mediaId: number, fetchFn: typeof fetch = fetch) {
	const [row] = await db
		.select({
			posterUrl: media.posterUrl,
			colorOf: sql<string | null>`${media.extra} ->> 'colorOf'`
		})
		.from(media)
		.where(eq(media.id, mediaId));
	if (!row?.posterUrl || row.colorOf === row.posterUrl) return;
	const color = await posterColor(row.posterUrl, fetchFn);
	// Kept even when unreadable (no colour): not fetched again until the poster changes
	const patch = color ? { color, colorOf: row.posterUrl } : { colorOf: row.posterUrl };
	await db
		.update(media)
		.set({ extra: sql`(${media.extra} - 'color') || ${JSON.stringify(patch)}::jsonb` })
		.where(eq(media.id, mediaId));
}

/** Works whose poster has no colour yet (backfill at worker start). */
export async function mediaWithoutColor(db: Db, limit = 200) {
	const rows = await db
		.select({ id: media.id })
		.from(media)
		.where(
			and(
				isNotNull(media.posterUrl),
				sql`${media.extra} ->> 'colorOf' is distinct from ${media.posterUrl}`
			)
		)
		.limit(limit);
	return rows.map((r) => r.id);
}
