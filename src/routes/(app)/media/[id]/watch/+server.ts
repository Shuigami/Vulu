import { error, json } from '@sveltejs/kit';
import { getBoss } from '#lib/server/app.ts';
import { QUEUES, requestJob, type WatchOutput } from '#lib/server/jobs.ts';
import type { RequestHandler } from './$types';

/**
 * Where to watch a work (#183), from TMDB through the worker (cached a day). Fetched by the
 * media page once shown, so its own response never waits for the worker.
 */
export const GET: RequestHandler = async ({ params }) => {
	const mediaId = Number(params.id);
	if (!Number.isInteger(mediaId) || mediaId <= 0) error(400);
	try {
		const { providers } = await requestJob<WatchOutput>(await getBoss(), QUEUES.watch, {
			mediaId
		});
		return json(providers);
	} catch (err) {
		console.error('[media] where to watch unavailable', err);
		return json(null);
	}
};
