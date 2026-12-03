// The worker does not run in the tests, but the app still queues jobs (imports): create the
// pg-boss tables and queues the way the worker does at startup.
import { PgBoss } from 'pg-boss';
import { QUEUES } from '../src/lib/server/jobs.ts';

export default async function globalSetup() {
	const boss = new PgBoss({ connectionString: process.env.DATABASE_URL!, schedule: false });
	await boss.start();
	for (const name of Object.values(QUEUES)) await boss.createQueue(name);
	await boss.stop({ graceful: false });
}
