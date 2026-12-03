// The critical flows (#40), one test each: small on purpose, CI runs them on every push.
import { expect, test } from '@playwright/test';
import { seedInProgress, seedMedia, signUp, unique } from './fixtures.ts';

test('signing up lands on the home page, signed in', async ({ page }) => {
	const username = `e2e_${unique()}`;
	await page.goto('/signup');
	await page.locator('input[name=email]').fill(`${username}@example.com`);
	await page.locator('input[name=username]').fill(username);
	await page.locator('input[name=password]').fill('e2e-password-123');
	await page.getByRole('button', { name: 'Create my account' }).click();
	// No worker: the client-side load of the home page waits for the provider jobs to time out (8 s)
	await expect(page).toHaveURL('/', { timeout: 15_000 });
	await expect(page.getByRole('heading', { name: 'Continue' })).toBeVisible();
});

test('a work found by the search is added to the library', async ({ page }) => {
	await signUp(page);
	const title = `E2E Book ${unique()}`;
	const id = await seedMedia('book', title, 300);
	await page.goto(`/search?q=${encodeURIComponent(title)}`);
	await page.getByRole('button', { name: `Add ${title} to my library` }).click();
	await expect(page).toHaveURL(`/media/${id}`);
	await page.goto('/library');
	await expect(page.getByText(title).first()).toBeVisible();
});

test('+1 on a library entry moves its progress and keeps it', async ({ page }) => {
	const user = await signUp(page);
	const title = `E2E Show ${unique()}`;
	await seedInProgress(user.id, await seedMedia('tv', title, 10));
	await page.goto('/library');
	// The page shows the new progress at once: wait for the save before reloading
	const saved = page.waitForResponse((r) => r.url().includes('?/increment') && r.ok());
	await page.getByRole('button', { name: `+1 for ${title}` }).click();
	await expect(page.getByText('1/10 episodes')).toBeVisible();
	await saved;
	await page.reload();
	await expect(page.getByText('1/10 episodes')).toBeVisible();
});

test('a Goodreads export is uploaded and its import queued', async ({ page }) => {
	await signUp(page);
	await page.goto('/import');
	const form = page.locator('form[action="?/goodreads"]');
	await form.locator('input[type=file]').setInputFiles({
		name: 'goodreads_library_export.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from('Title,Author,ISBN,ISBN13,Exclusive Shelf\nDune,Frank Herbert,,,read\n')
	});
	await form.getByRole('button', { name: 'Import from Goodreads' }).click();
	await expect(page.getByText('Import started.')).toBeVisible();
	// No worker in the tests: the job waits
	await expect(page.getByText('Waiting')).toBeVisible();
});

test('a public profile is readable signed out', async ({ page, browser }) => {
	const user = await signUp(page);
	const title = `E2E Watching ${unique()}`;
	await seedInProgress(user.id, await seedMedia('tv', title, 10));
	const visitor = await browser.newPage();
	await visitor.goto(`/u/${user.username}`);
	await expect(visitor.getByRole('heading', { level: 1, name: user.username })).toBeVisible();
	await expect(visitor.getByText(title).first()).toBeVisible();
	await visitor.close();
});
