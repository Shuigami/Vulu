import { json } from '@sveltejs/kit';
import { db } from '#lib/server/app.ts';
import { requireUser } from '#lib/server/guard.ts';
import { latestImport } from '#lib/server/imports/match.ts';
import type { RequestHandler } from './$types';

/** The running or last import, polled by the home page's banner. */
export const GET: RequestHandler = async ({ locals, url }) =>
	json(await latestImport(db, requireUser(locals, url).id));
