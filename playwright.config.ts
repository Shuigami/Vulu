import { defineConfig, devices } from '@playwright/test';

// End-to-end tests (e2e/): the built app, no worker, so providers are never called. Needs a
// migrated database, like `pnpm test` (DATABASE_URL, read from .env when not set).
// Served by `vite preview`: adapter-node assumes https without a proxy header, and Better Auth
// would then not recognise its own http://localhost URLs.
if (!process.env.DATABASE_URL) {
	try {
		process.loadEnvFile();
	} catch {
		// no .env: DATABASE_URL must come from the environment
	}
}

const PORT = 4173;
const origin = `http://localhost:${PORT}`;

export default defineConfig({
	testDir: 'e2e',
	globalSetup: './e2e/global-setup.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['github'], ['list']] : 'list',
	use: { baseURL: origin, locale: 'en-US', trace: 'retain-on-failure' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: {
		command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
		url: origin,
		reuseExistingServer: !process.env.CI,
		timeout: 240_000,
		env: {
			BETTER_AUTH_URL: origin,
			// Test-only value: the e2e database is throwaway
			BETTER_AUTH_SECRET: 'e2e-secret-for-the-throwaway-test-database',
			DATABASE_URL: process.env.DATABASE_URL ?? ''
		}
	}
});
