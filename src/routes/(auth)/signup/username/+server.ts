import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/app.ts';
import { users } from '#lib/server/db/schema.ts';
import { USERNAME_RE } from '#lib/username.ts';
import type { RequestHandler } from './$types';

/** `?name=`: whether the username is free, said while it is typed (the sign-up checks again). */
export const GET: RequestHandler = async ({ url }) => {
	const name = url.searchParams.get('name') ?? '';
	if (!USERNAME_RE.test(name)) error(400);
	return json({ free: (await db.$count(users, eq(users.username, name))) === 0 });
};
