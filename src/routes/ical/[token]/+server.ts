// The member's calendar for Google, Apple or another app: /ical/<token>.ics. No session: the
// secret token in the address identifies the member (settings > notifications).
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { calendarFeed } from '#lib/server/ical.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	const feed = await calendarFeed(db, params.token.replace(/\.ics$/, ''), url.origin);
	if (!feed) error(404, 'Unknown calendar');
	return new Response(feed, {
		headers: {
			'content-type': 'text/calendar; charset=utf-8',
			'content-disposition': 'inline; filename="vulu.ics"',
			'cache-control': 'private, max-age=900',
			'x-robots-tag': 'noindex'
		}
	});
};
