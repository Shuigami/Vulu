// The critical flows (#40), one test each: small on purpose, CI runs them on every push.
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
	seedIsbn,
	cacheAuthor,
	cacheClassics,
	entryOf,
	seedEpisodes,
	seedInProgress,
	seedMedia,
	seedMaker,
	seedColor,
	seedPlanned,
	seedPoster,
	seedProgress,
	seedRankedList,
	seedRelease,
	seedStill,
	seedUndated,
	signUp,
	startQueues,
	unique
} from './fixtures.ts';
import { container, opf, zipOf } from '../src/lib/epub.fixture.ts';

/** The media page's "⋯" menu, opened once the page is hydrated (before, the button does nothing). */
async function openActions(page: Page, title: string) {
	const menu = page.getByRole('dialog', { name: title });
	await expect(async () => {
		await page.getByRole('button', { name: 'More actions' }).click();
		await expect(menu).toBeVisible({ timeout: 1000 });
	}).toPass();
	return menu;
}

/** Presses a star and slides by `stars` of its width before letting go. */
async function slide(page: Page, star: Locator, stars: number) {
	const box = (await star.boundingBox())!;
	const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + stars * box.width, y, { steps: 6 });
	await page.mouse.up();
}

test('signing up lands on the home page, signed in', async ({ page }) => {
	const username = `e2e_${unique()}`;
	await page.goto('/signup');
	await page.locator('input[name=email]').fill(`${username}@example.com`);
	await page.locator('input[name=username]').fill(username);
	await page.locator('input[name=password]').fill('e2e-password-123');
	await page.getByRole('button', { name: 'Create my account' }).click();
	// A new library starts with the quick start (#130)
	await expect(page).toHaveURL('/start', { timeout: 15_000 });
	await expect(page.getByRole('heading', { name: 'What do you follow?' })).toBeVisible();
});

test('a work found by the search is added to the library', async ({ page }) => {
	await signUp(page);
	const title = `E2E Book ${unique()}`;
	const id = await seedMedia('book', title, 300);
	await page.goto(`/search?q=${encodeURIComponent(title)}`);
	await page.getByRole('button', { name: `Add ${title} as “To read”` }).click();
	// The results stay: the buttons become the status, which a tap changes
	const status = page.getByRole('button', { name: `Change the status of ${title}` });
	await expect(status).toHaveText(/To read/);
	await status.click();
	await page
		.getByRole('dialog', { name: title })
		.getByRole('button', { name: 'In progress' })
		.click();
	await expect(status).toHaveText(/In progress/);
	await page.getByRole('link', { name: title }).click();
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
	// Two +1 in a row, then both taken back in place
	await page.getByRole('button', { name: `+1 for ${title}` }).click();
	await expect(page.getByRole('button', { name: `Undo the last +1 on ${title}` })).toBeVisible();
	await page.getByRole('button', { name: `+1 for ${title}` }).click();
	await expect(page.getByText('3/10 episodes')).toBeVisible();
	await page.getByRole('button', { name: `Undo the last +1 on ${title}` }).click();
	await expect(page.getByText('1/10 episodes')).toBeVisible();
	await page.reload();
	await expect(page.getByText('1/10 episodes')).toBeVisible();
});

test('a Goodreads export is uploaded and its import queued', async ({ page }) => {
	await signUp(page);
	await page.goto('/import');
	await page.getByRole('link', { name: 'Goodreads' }).click();
	const form = page.locator('form[action$="/goodreads"]');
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

test('an episode seen with +1 is rated from the notice, stars only (#123)', async ({ page }) => {
	const user = await signUp(page);
	const title = `Show ${unique()}`;
	const mediaId = await seedMedia('tv', title, 3);
	const [e1, e2] = await seedEpisodes(mediaId, 3);
	await seedInProgress(user.id, mediaId);
	await page.goto('/library');
	await page.getByRole('button', { name: `+1 for ${title}` }).click();
	const notice = page.getByRole('status').filter({ hasText: 'Episode seen' });
	await expect(notice).toContainText(`${title} · S1E1`);
	await notice.getByRole('button', { name: 'Rate it' }).click();
	const rate = page.getByRole('dialog', { name: 'What did you think of S1E1?' });
	await expect(rate).toContainText('Episode 1');
	await expect(rate.getByRole('textbox')).toHaveCount(0);
	await rate.getByRole('button', { name: '4 stars out of 5', exact: true }).click();
	await rate.getByRole('button', { name: 'Save' }).click();
	await expect(rate).toBeHidden();

	// Seen on its own page, where the stars are: asked on the next page instead
	await page.goto(`/media/${mediaId}/episodes/${e2}`);
	await page.getByRole('button', { name: 'Mark seen' }).first().click();
	await expect(page.getByRole('button', { name: 'Seen', exact: true }).first()).toBeVisible();
	await expect(notice).toBeHidden();
	await page.getByRole('link', { name: 'Library' }).first().click();
	await expect(notice).toContainText(`${title} · S1E2`);
	await notice.getByRole('button', { name: 'Rate it' }).click();
	const rate2 = page.getByRole('dialog', { name: 'What did you think of S1E2?' });
	await rate2.getByRole('button', { name: '3 stars out of 5', exact: true }).click();
	await rate2.getByRole('button', { name: 'Save' }).click();
	await expect(rate2).toBeHidden();
	await page.goto(`/media/${mediaId}/episodes/${e2}`);
	await expect(
		page.getByRole('button', { name: '3 stars out of 5', exact: true }).first()
	).toHaveAttribute('aria-pressed', 'true');

	await page.goto(`/media/${mediaId}/episodes/${e1}`);
	await expect(page.getByRole('button', { name: '4 stars out of 5', exact: true })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
});

test('a book jumps to the page reached from the home card, then is finished and rated', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `Book ${unique()}`;
	const mediaId = await seedMedia('book', title, 300);
	await seedInProgress(user.id, mediaId);
	await page.goto('/');

	// A book by page has no +1: its page is typed in place
	await expect(page.getByRole('button', { name: `+1 page for ${title}` })).toHaveCount(0);
	const pill = page.getByRole('button', { name: `Type the page reached in ${title}` });
	const field = page.getByRole('textbox', { name: `Type the page reached in ${title}` });
	await pill.click();
	await field.fill('187');
	await field.press('Enter');
	await expect(pill).toHaveText(/^\s*187 \/ 300/);

	// Undone for a few seconds
	// Shown at once, sent once the change it takes back is saved
	const undone = page.waitForResponse((r) => r.url().includes('?/unplace'));
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(pill).toHaveText(/^\s*0 \/ 300/);
	await undone;
	await page.reload();
	await expect(pill).toHaveText(/^\s*0 \/ 300/);

	// The last page finishes it, then the rating is asked (#123)
	await pill.click();
	await field.fill('999');
	await page.getByRole('button', { name: 'Confirm' }).click();
	// A discreet notice first, blocking nothing; its tap opens the rating sheet
	const notice = page.getByRole('status').filter({ hasText: 'Rate it' });
	await expect(notice).toContainText(title);
	await notice.getByRole('button', { name: new RegExp(title) }).click();
	const rate = page.getByRole('dialog', { name: 'Finished! How was the read?' });
	await expect(rate).toBeVisible();
	await rate.getByRole('button', { name: '4 stars out of 5', exact: true }).click();
	await rate.getByRole('button', { name: 'Save' }).click();
	await expect(rate).toBeHidden();

	await page.goto(`/media/${mediaId}`);
	await expect(page.getByRole('button', { name: '4 stars out of 5', exact: true })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
});

test('the review is written in the rating sheet, from the tracking card', async ({ page }) => {
	const user = await signUp(page);
	const title = `Review ${unique()}`;
	const mediaId = await seedMedia('movie', title, 1);
	await seedInProgress(user.id, mediaId);
	await page.goto(`/media/${mediaId}`);
	await (await openActions(page, title)).getByRole('button', { name: 'Close' }).click();

	await page.getByRole('button', { name: '✎ Write a review' }).click();
	const sheet = page.getByRole('dialog', { name: 'My rating and review' });
	await sheet.getByRole('button', { name: '4 stars out of 5', exact: true }).click();
	await sheet.getByRole('textbox').fill('A quiet film that stays with you.');
	await sheet.getByRole('checkbox', { name: /Contains spoilers/ }).check();
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(sheet).toBeHidden();

	// The card says a review exists
	await expect(page.getByRole('button', { name: 'My review ›' })).toBeVisible();
	await expect(page.getByRole('button', { name: '4 stars out of 5', exact: true })).toHaveAttribute(
		'aria-pressed',
		'true'
	);

	// Opened again, filled with it; saving the tracking card keeps it
	await page.getByRole('button', { name: 'My review ›' }).click();
	await expect(sheet.getByRole('textbox')).toHaveValue('A quiet film that stays with you.');
	await sheet.getByRole('button', { name: 'Cancel' }).click();
	const saved = page.waitForResponse((r) => r.url().includes('?/update') && r.ok());
	await page.getByRole('button', { name: '5 stars out of 5', exact: true }).click();
	await saved;
	await page.reload();
	await expect(page.getByRole('button', { name: 'My review ›' })).toBeVisible();
});

test('a movie finished on its page is rated on the next page, and can be removed', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `Movie ${unique()}`;
	const mediaId = await seedMedia('movie', title, 1);
	await seedInProgress(user.id, mediaId);
	await page.goto(`/media/${mediaId}`);
	// Once the page is hydrated (the "⋯" menu opens), the status menu saves on change
	await (await openActions(page, title)).getByRole('button', { name: 'Close' }).click();

	// Finished on its own page: the stars are right there, so the rating waits for the next page (#123)
	const saved = page.waitForResponse((r) => r.url().includes('?/update') && r.ok());
	await page.getByRole('combobox', { name: 'Status' }).selectOption('completed');
	await saved;
	const notice = page.getByRole('status').filter({ hasText: 'Rate it' });
	await expect(notice).toBeHidden();
	await page.getByRole('link', { name: 'Library' }).first().click();
	await expect(notice).toContainText(title);
	await notice.getByRole('button', { name: 'Not now' }).click();
	await expect(notice).toBeHidden();

	// Removing it stays on the page, which offers to add it again (no toast)
	await page.goto(`/media/${mediaId}`);
	await (
		await openActions(page, title)
	)
		.getByRole('button', { name: 'Remove from my library' })
		.click();
	await page.locator('button[formaction="?/remove"]').click();
	await expect(page.locator('form[action="?/add"]')).toBeVisible();
	await expect(page.getByRole('status')).not.toContainText('Removed');
	await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
});

test.describe('on iOS', () => {
	// iOS Safari has no vibrate(): haptics.ts puts an invisible switch in every button instead
	test.use({
		userAgent:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
	});
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(() => delete (Navigator.prototype as { vibrate?: unknown }).vibrate);
	});

	test('the back swipe brings the previous page back without a transition of its own', async ({
		page
	}) => {
		const user = await signUp(page);
		const title = `Movie ${unique()}`;
		const mediaId = await seedMedia('movie', title, 1);
		await seedInProgress(user.id, mediaId);
		await page.goto('/library');
		// Hydrated: the haptic switches are in
		await expect(page.locator('[data-haptic-overlay]').first()).toBeAttached();
		// iOS only shows its picture of the page when its entry is on "auto" as it is left
		const restoration = () => page.evaluate(() => history.scrollRestoration);
		await page.evaluate(() => {
			const push = history.pushState;
			history.pushState = function (...args) {
				(window as unknown as { leftOn: string }).leftOn = history.scrollRestoration;
				return push.apply(this, args);
			};
		});
		await page.locator(`main a[href="/media/${mediaId}"]`).first().click();
		await expect(page.getByRole('heading', { name: title })).toBeVisible();
		expect(await page.evaluate(() => (window as unknown as { leftOn: string }).leftOn)).toBe(
			'auto'
		);
		await expect.poll(restoration).toBe('auto');

		await page.evaluate(() => {
			const w = window as unknown as { transitions: number };
			w.transitions = 0;
			const start = document.startViewTransition.bind(document);
			document.startViewTransition = (...args) => (w.transitions++, start(...args));
		});
		// The finger lands on the edge: the previous page is asked for before the swipe ends
		const touch = (type: string) =>
			page.evaluate((type) => {
				const target = document.body;
				const at = new Touch({ identifier: 1, target, clientX: 4, clientY: 300 });
				const touches = type === 'touchstart' ? [at] : [];
				target.dispatchEvent(new TouchEvent(type, { touches, bubbles: true }));
			}, type);
		const asked = page.waitForRequest((r) => r.url().includes('/library/__data.json'));
		await touch('touchstart');
		await asked;
		expect(page.url()).toContain(`/media/${mediaId}`);
		await touch('touchcancel');
		await page.goBack();
		await expect(page.locator(`main a[href="/media/${mediaId}"]`).first()).toBeVisible();
		await expect(page.locator('html')).not.toHaveAttribute('data-swiped-back');
		expect(
			await page.evaluate(() => (window as unknown as { transitions: number }).transitions)
		).toBe(0);
		await expect.poll(restoration).toBe('auto');
	});

	test('the haptic switches do not submit the tracking card again', async ({ page }) => {
		const user = await signUp(page);
		const title = `Movie ${unique()}`;
		const mediaId = await seedMedia('movie', title, 1);
		await seedInProgress(user.id, mediaId);
		const saves: string[] = [];
		page.on('request', (r) => r.method() === 'POST' && saves.push(new URL(r.url()).search));
		await page.goto(`/media/${mediaId}`);

		// Removing used to post "?/update" right after "?/remove" (the switch's change event
		// bubbled to the form saved on change), and the page fell on "Error 204"
		await (
			await openActions(page, title)
		)
			.getByRole('button', { name: 'Remove from my library' })
			.click();
		await page.locator('button[formaction="?/remove"]').click();
		await expect(page.locator('form[action="?/add"]')).toBeVisible();
		await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
		expect(saves).toEqual(['?/remove']);
	});

	test('a finger on a button scrolls the page: it is a haptic switch only for a tap', async ({
		page
	}) => {
		const user = await signUp(page);
		const run = unique();
		for (const n of ['One', 'Two'])
			await seedPlanned(user.id, await seedMedia('movie', `E2E ${n} ${run}`, 1));
		await page.goto('/lists');
		await page.locator('input[name=name]').fill('E2E switches');
		await page.getByRole('button', { name: 'Create' }).click();
		const poster = page.getByRole('button', { name: `E2E One ${run}`, exact: true });
		const overlay = poster.locator('[data-haptic-overlay]');
		await expect(overlay).toBeAttached();
		// iOS keeps for a switch any finger landing on it: none may be waiting under a button
		await expect(page.locator('button [switch]')).toHaveCount(0);
		await overlay.evaluate((el) =>
			el.addEventListener('click', () => (el.dataset.ticked = String(el.hasAttribute('switch'))))
		);
		await poster.click();
		await expect(overlay).toHaveAttribute('data-ticked', 'true');
		await expect(poster).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator('button [switch]')).toHaveCount(0);
	});

	test('"Rate it" on the notice opens the rating sheet', async ({ page }) => {
		const user = await signUp(page);
		const title = `Book ${unique()}`;
		await seedInProgress(user.id, await seedMedia('book', title, 100));
		await page.goto('/');
		await page.getByRole('button', { name: `Type the page reached in ${title}` }).click();
		await page.getByRole('textbox', { name: title }).fill('100');
		await page.getByRole('textbox', { name: title }).press('Enter');
		// The switch the haptics put in each button must not shrink what can be tapped
		await page.getByRole('button', { name: '★ Rate it' }).click();
		await expect(page.getByRole('dialog', { name: 'Finished! How was the read?' })).toBeVisible();
	});
});

test('new episodes are flagged, and a muted show leaves Continue (#124, #140)', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `E2E Airing ${unique()}`;
	const id = await seedMedia('tv', title, 8);
	await seedEpisodes(id, 8);
	await seedProgress(user.id, await seedInProgress(user.id, id), 5);
	await page.goto('/');
	const card = page.locator('[data-entry]', { hasText: title });
	await expect(card.getByText('3 to watch', { exact: true })).toBeVisible();
	if (process.env.E2E_SHOTS) await card.screenshot({ path: `${process.env.E2E_SHOTS}/new.png` });

	await page.goto(`/media/${id}`);
	const saved = page.waitForResponse((r) => r.url().includes('?/update') && r.ok());
	await (
		await openActions(page, title)
	)
		.getByRole('button', { name: 'Not interested any more' })
		.click();
	await saved;
	await expect(page.getByText(/^Not interested: its new episodes/)).toBeVisible();
	if (process.env.E2E_SHOTS)
		await page.locator('#entry').screenshot({ path: `${process.env.E2E_SHOTS}/muted.png` });
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Continue', exact: true })).toBeVisible();
	await expect(page.locator('[data-entry]', { hasText: title })).toHaveCount(0);
	await page.goto('/library?muted');
	await expect(page.getByText(title).first()).toBeVisible();
	if (process.env.E2E_SHOTS)
		await page.screenshot({ path: `${process.env.E2E_SHOTS}/library.png` });
});

test('unseen episodes are blurred until revealed, unless turned off (#125)', async ({ page }) => {
	const user = await signUp(page);
	const title = `E2E Spoilers ${unique()}`;
	const id = await seedMedia('tv', title, 8);
	const ids = await seedEpisodes(id, 8);
	await seedProgress(user.id, await seedInProgress(user.id, id), 5);
	const reveal = page.getByRole('button', { name: 'Spoiler: tap to reveal' });

	await page.goto(`/media/${id}/episodes/${ids[6]}`);
	await expect(reveal.first()).toBeVisible();
	if (process.env.E2E_SHOTS)
		await page.screenshot({ path: `${process.env.E2E_SHOTS}/spoiler.png` });
	await reveal.first().click();
	await expect(reveal).toHaveCount(0);
	// A seen episode is never hidden
	await page.goto(`/media/${id}/episodes/${ids[2]}`);
	await expect(page.getByRole('heading', { name: 'Episode 3' })).toBeVisible();
	await expect(reveal).toHaveCount(0);

	// Saved as soon as it is picked (#186)
	await page.goto('/settings/tracking');
	const saved = page.waitForResponse((r) => r.url().includes('?/preferences') && r.ok());
	await page.getByLabel('Show everything').check();
	await saved;
	await page.goto(`/media/${id}/episodes/${ids[6]}`);
	await expect(page.getByRole('heading', { name: 'Episode 7' })).toBeVisible();
	await expect(reveal).toHaveCount(0);
});

test('the library switches to a list and changes several statuses at once (#129)', async ({
	page
}) => {
	const user = await signUp(page);
	const run = unique();
	const titles = [`E2E Bulk A ${run}`, `E2E Bulk B ${run}`, `E2E Bulk C ${run}`];
	for (const t of titles) await seedInProgress(user.id, await seedMedia('book', t, 300));

	await page.goto('/library');
	await page.getByRole('link', { name: 'List', exact: true }).click();
	await expect(page).toHaveURL(/view=list/);
	// Kept on this device
	await page.goto('/library');
	await expect(page.getByRole('link', { name: 'List', exact: true })).toHaveAttribute(
		'aria-current',
		'page'
	);

	await page.getByRole('button', { name: 'Select' }).click();
	await page.getByLabel(`Select ${titles[0]}`).check();
	await page.getByLabel(`Select ${titles[1]}`).check();
	await expect(page.getByText('2 selected')).toBeVisible();
	if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/bulk.png` });
	await page.getByLabel('Change the status').selectOption('completed');
	await page.getByRole('toolbar').getByRole('button', { name: 'Apply' }).first().click();
	await expect(page.getByText('2 selected')).toHaveCount(0);
	await page.goto('/library?status=completed');
	await expect(page.getByText(titles[0]).first()).toBeVisible();
	await expect(page.getByText(titles[1]).first()).toBeVisible();
	await expect(page.getByText(titles[2])).toHaveCount(0);
});

test('a book series opened from the search moves from one volume to the next (#137)', async ({
	page
}) => {
	await signUp(page);
	const series = `E2E Saga ${unique()}`;
	const ids = [];
	for (const n of [1, 2, 3]) ids.push(await seedMedia('book', `${series} Tome ${n}`, 200));

	await page.goto(`/search?q=${encodeURIComponent(series)}`);
	// Its own row: the fuzzy search also finds the sagas of earlier runs (retries, a reused database)
	await expect(page.locator('li', { hasText: series }).getByText('3 volumes')).toBeVisible();
	await page
		.getByRole('link', { name: new RegExp(`${series} Tome 1`) })
		.first()
		.click();
	await expect(page).toHaveURL(`/media/${ids[0]}`);
	await page.keyboard.press('ArrowRight');
	await expect(page).toHaveURL(`/media/${ids[1]}`);

	const strip = page.getByRole('navigation', { name: 'Volumes of the series' });
	await expect(strip.getByRole('link', { name: 'Volume 2' })).toHaveAttribute(
		'aria-current',
		'page'
	);
	if (process.env.E2E_SHOTS)
		await page.locator('main').screenshot({ path: `${process.env.E2E_SHOTS}/volumes.png` });
	await strip.getByRole('link', { name: 'Volume 3' }).click();
	await expect(page).toHaveURL(`/media/${ids[2]}`);
});

test('the quick start adds a seen work and a wanted one (#130)', async ({ page, browser }) => {
	// Someone else watching a work makes it "popular on Vulu": the first cards
	const other = await (await browser.newContext()).newPage();
	const friend = await signUp(other);
	for (const n of [1, 2]) {
		const id = await seedMedia('movie', `E2E Popular ${n} ${unique()}`, 1);
		await seedInProgress(friend.id, id);
	}
	await signUp(page);
	await page.goto('/start');
	// Only the types picked first
	await page.getByRole('checkbox', { name: 'Movies' }).check();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	// The classics first, left out by itself when no provider answers (no worker here)
	const skip = page.getByRole('button', { name: 'Skip', exact: true });
	await expect(async () => {
		if (await skip.isVisible()) await skip.click({ timeout: 500 });
		await expect(page.getByRole('heading', { name: 'Quick start' })).toBeVisible({ timeout: 500 });
	}).toPass();
	if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/start.png` });
	const card = page.locator('article');
	const first = await card.locator('h2').textContent();
	await page.getByRole('button', { name: 'Seen', exact: true }).click();
	// It stays to be rated, then can be taken back
	await expect(card).toContainText('Seen. Your rating?');
	await expect(card.locator('h2')).toHaveText(first!);
	await expect(page.getByText('1 added')).toBeVisible();
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByText('0 added')).toBeVisible();
	await page.getByRole('button', { name: 'Seen', exact: true }).click();
	const rated = page.waitForResponse((r) => r.url().includes('?/rate') && r.ok());
	await card.getByRole('button', { name: '4 stars out of 5' }).click();
	await rated;
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	// The next card, once the first one has flown away
	await expect(card.locator('h2')).not.toHaveText(first!);
	await page.keyboard.press('ArrowUp');
	await expect(page.getByText('2 added')).toBeVisible();

	await page.getByRole('link', { name: 'Finish' }).click();
	await expect(page).toHaveURL('/library');
	await expect(page.getByRole('link', { name: 'Seen 1' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'To watch 1' })).toBeVisible();
});

test('the command palette moves a progress without leaving the page (#135)', async ({ page }) => {
	const user = await signUp(page);
	const title = `E2E Palette ${unique()}`;
	const id = await seedMedia('tv', title, 8);
	await seedProgress(user.id, await seedInProgress(user.id, id), 5);
	await page.goto('/lists');
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	// Once the page is hydrated
	await expect(async () => {
		await page.keyboard.press('Control+k');
		await expect(palette).toBeVisible({ timeout: 1000 });
	}).toPass();
	await palette.getByRole('combobox').fill(title.slice(0, 14));
	await expect(palette.getByRole('option', { name: `+1 ${title} 5 → 6 / 8` })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	if (process.env.E2E_SHOTS)
		await palette.screenshot({ path: `${process.env.E2E_SHOTS}/palette.png` });
	await page.keyboard.press('Enter');
	await expect(palette).toBeHidden();
	await expect(page).toHaveURL('/lists');
	await page.keyboard.press('Control+k');
	await palette.getByRole('combobox').fill(title);
	await expect(palette.getByRole('option', { name: `+1 ${title} 6 → 7 / 8` })).toBeVisible();
	// Pages too
	await palette.getByRole('combobox').fill('stati');
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL('/stats');
});

test('+1 made offline is kept, then saved once when back online (#133)', async ({
	page,
	context
}) => {
	const user = await signUp(page);
	const title = `E2E Offline ${unique()}`;
	const id = await seedMedia('tv', title, 300);
	await seedProgress(user.id, await seedInProgress(user.id, id), 5);
	await page.goto('/');
	const card = page.locator('[data-entry]', { hasText: title });
	const plus = card.getByRole('button', { name: `+1 episode for ${title}` });
	await expect(plus).toBeVisible();
	await context.setOffline(true);
	await plus.click();
	await plus.click();
	await expect(card.getByText('7', { exact: true })).toBeVisible();
	await expect(card.locator('[data-pending-sync]')).toBeVisible();
	const queue = await page.evaluate(() => localStorage.getItem('vulu:offline-queue'));
	if (process.env.E2E_SHOTS)
		await card.screenshot({ path: `${process.env.E2E_SHOTS}/offline.png` });
	await context.setOffline(false);
	// The home page reloads its data (provider suggestions time out without a worker)
	await expect(card.locator('[data-pending-sync]')).toBeHidden({ timeout: 20_000 });
	await expect(card.getByText('7', { exact: true })).toBeVisible();
	// The same queue sent again (a lost answer, another tab): nothing more is applied
	const again = await page.evaluate(
		(body) =>
			fetch('/sync', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body
			}).then((r) => r.json()),
		queue!
	);
	expect(Object.values(again)).toEqual(['duplicate', 'duplicate']);
	await page.reload();
	await expect(card.getByText('7', { exact: true })).toBeVisible();
});

test('a page typed offline is kept, then saved when back online', async ({ page, context }) => {
	const user = await signUp(page);
	const title = `E2E Offline page ${unique()}`;
	const id = await seedMedia('book', title, 300);
	await seedProgress(user.id, await seedInProgress(user.id, id), 5);
	await page.goto('/');
	const card = page.locator('[data-entry]', { hasText: title });
	const pill = card.getByRole('button', { name: /^Type the page/ });
	await expect(pill).toHaveText(/^\s*5 \/ 300/);
	await context.setOffline(true);
	await pill.click();
	await card.getByRole('textbox').fill('42');
	await card.getByRole('textbox').press('Enter');
	await expect(pill).toHaveText(/^\s*42 \/ 300/);
	await expect(card.locator('[data-pending-sync]')).toBeVisible();
	await context.setOffline(false);
	await expect(card.locator('[data-pending-sync]')).toBeHidden({ timeout: 20_000 });
	await page.reload();
	await expect(pill).toHaveText(/^\s*42 \/ 300/);
});

test('Tonight suggests planned works that fit the time, never those of Continue (#134)', async ({
	page
}) => {
	const user = await signUp(page);
	const run = unique();
	const show = await seedMedia('tv', `E2E Short show ${run}`, 8, 22);
	await seedEpisodes(show, 8);
	await seedPlanned(user.id, show);
	const current = await seedMedia('tv', `E2E Current show ${run}`, 8, 22);
	await seedEpisodes(current, 8);
	await seedInProgress(user.id, current);
	await seedPlanned(user.id, await seedMedia('movie', `E2E Short film ${run}`, 1, 42));
	await seedPlanned(user.id, await seedMedia('movie', `E2E Long film ${run}`, 1, 120));
	await page.goto('/');
	const tonight = page.getByRole('region', { name: 'Tonight' });
	await tonight.getByRole('button', { name: '30 min' }).click();
	await expect(tonight.getByText('1 episode · 22 min')).toBeVisible();
	await expect(tonight.getByRole('link', { name: `E2E Short film ${run}` })).toBeHidden();
	await tonight.getByRole('button', { name: '1 h' }).click();
	await expect(tonight.getByText('2 episodes · 44 min')).toBeVisible();
	await expect(tonight.getByRole('link', { name: `E2E Short film ${run}` })).toBeVisible();
	await expect(tonight.getByRole('link', { name: `E2E Long film ${run}` })).toBeHidden();
	if (process.env.E2E_SHOTS)
		await tonight.screenshot({ path: `${process.env.E2E_SHOTS}/tonight.png` });
	await expect(page.locator('[data-entry]', { hasText: `E2E Current show ${run}` })).toBeVisible();
	await expect(tonight.getByRole('link', { name: `E2E Current show ${run}` })).toHaveCount(0);
	// Started, it moves up to "Continue"
	await tonight.getByRole('button', { name: `Start E2E Short show ${run}` }).click();
	await expect(page.locator('[data-entry]', { hasText: `E2E Short show ${run}` })).toBeVisible({
		timeout: 20_000
	});
	await expect(tonight.getByRole('link', { name: `E2E Short show ${run}` })).toHaveCount(0);
});

test('a long title in Tonight stays within a phone screen (#149)', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const user = await signUp(page);
	const title = `E2E A very long film title that never ends, the director's cut ${unique()}`;
	await seedPlanned(user.id, await seedMedia('movie', title, 1, 50));
	await page.goto('/');
	await expect(
		page.getByRole('region', { name: 'Tonight' }).getByRole('link', { name: title })
	).toBeAttached();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('completing a work is celebrated, with a message only under reduced motion (#127)', async ({
	page
}) => {
	const user = await signUp(page);
	const run = unique();
	for (const n of [1, 2])
		await seedInProgress(user.id, await seedMedia('movie', `E2E Party ${n} ${run}`, 1));
	await page.goto('/lists');
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	const complete = async (n: number) => {
		await expect(async () => {
			await page.keyboard.press('Control+k');
			await expect(palette).toBeVisible({ timeout: 1000 });
		}).toPass();
		await palette.getByRole('combobox').fill(`E2E Party ${n} ${run}`);
		await palette.getByRole('option', { name: `Mark E2E Party ${n} ${run} as seen` }).click();
	};
	await complete(1);
	await expect(page.locator('.burst')).toHaveCount(1);
	await expect(page.locator('.burst')).toHaveCount(0);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await complete(2);
	await expect(page.getByText(`Finished: E2E Party 2 ${run}`)).toBeVisible();
	await expect(page.locator('.burst')).toHaveCount(0);
});

test('a card poster flies into the media page and back, not under reduced motion (#122)', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `E2E Flight ${unique()}`;
	const id = await seedMedia('movie', title, 1);
	await seedInProgress(user.id, id);
	// Records each transition: the poster named before (old page) and inside the update (new page)
	await page.addInitScript(() => {
		const w = window as unknown as { vt: string[][] };
		w.vt = [];
		const start = document.startViewTransition?.bind(document);
		if (!start) return;
		const named = () =>
			[...document.querySelectorAll<HTMLElement>('[data-poster], [data-poster-skeleton]')]
				.filter((el) => el.style.viewTransitionName === 'poster')
				.map((el) =>
					el.hasAttribute('data-poster-skeleton')
						? 'skeleton'
						: el.hasAttribute('data-poster-main')
							? 'main'
							: 'card'
				);
		document.startViewTransition = ((update: () => Promise<void>) => {
			const entry = [named().join() || 'none'];
			w.vt.push(entry);
			return start(async () => {
				await update();
				entry.push(named().join() || 'none');
			});
		}) as typeof document.startViewTransition;
	});
	const transitions = () => page.evaluate(() => (window as unknown as { vt: string[][] }).vt);
	await page.goto('/library');
	await page.getByRole('link', { name: title }).first().click();
	await expect(page).toHaveURL(`/media/${id}`);
	await expect.poll(transitions).toEqual([['card', 'main']]);
	await page.goBack();
	await expect(page).toHaveURL('/library');
	await expect.poll(transitions).toEqual([
		['card', 'main'],
		['main', 'card']
	]);
	// A slow page (a real network): the poster flies into the loading placeholder, then on
	await page.route('**/__data.json*', async (route) => {
		await new Promise((r) => setTimeout(r, 700));
		await route.continue();
	});
	await page.getByRole('link', { name: title }).first().click();
	await expect(page).toHaveURL(`/media/${id}`);
	await expect.poll(transitions).toEqual([
		['card', 'main'],
		['main', 'card'],
		['card', 'skeleton'],
		['skeleton', 'main']
	]);
	await page.unroute('**/__data.json*');
	await page.goBack();
	await expect(page).toHaveURL('/library');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const before = (await transitions()).length;
	await page.getByRole('link', { name: title }).first().click();
	await expect(page).toHaveURL(`/media/${id}`);
	expect(await transitions()).toHaveLength(before);
});

test('a work with a poster colour gets its tint, others look as before (#132)', async ({
	page
}) => {
	const tinted = await seedMedia('movie', `E2E Tint ${unique()}`, 1);
	await seedColor(tinted, '#c0392b');
	const plain = await seedMedia('movie', `E2E Plain ${unique()}`, 1);
	await page.goto(`/media/${tinted}`);
	const glow = page.locator('[data-ambient]');
	await expect(glow).toHaveCount(1);
	expect(await glow.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain(
		'radial-gradient'
	);
	if (process.env.E2E_SHOTS) {
		await page.screenshot({ path: `${process.env.E2E_SHOTS}/tint-light.png` });
		await page.emulateMedia({ colorScheme: 'dark' });
		await page.screenshot({ path: `${process.env.E2E_SHOTS}/tint-dark.png` });
	}
	await page.goto(`/media/${plain}`);
	await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	await expect(glow).toHaveCount(0);
});

test('the empty search box offers the recent searches (#128)', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	const query = `E2E Recent ${unique()}`;
	await page.goto(`/search?q=${encodeURIComponent(query)}`);
	// Recorded once the page is hydrated
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem('vulu:recent-searches')))
		.toContain(query);
	await page.goto('/');
	const box = page.locator('header input[name="q"]');
	// Once the page is hydrated, the list opens on focus
	await expect(async () => {
		await box.blur();
		await box.click();
		await expect(page.getByRole('option', { name: query })).toBeVisible({ timeout: 1000 });
	}).toPass();
	await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Oops');
	expect(errors).toEqual([]);
});

test.describe('before the JavaScript has loaded (#147)', () => {
	test.use({ javaScriptEnabled: false });

	test('signing up and in work from the plain forms', async ({ page, context }) => {
		const username = `e2e_${unique()}`;
		await page.goto('/signup');
		await page.locator('input[name=email]').fill(`${username}@example.com`);
		await page.locator('input[name=username]').fill(username);
		await page.locator('input[name=password]').fill('e2e-password-123');
		await page.getByRole('button', { name: 'Create my account' }).click();
		// Without JavaScript the page waits for the provider suggestions (no worker in tests)
		await expect(page).toHaveURL('/start', { timeout: 20_000 });
		await expect(page.getByRole('heading', { name: 'What do you follow?' })).toBeVisible();

		await context.clearCookies();
		await page.goto('/login?redirectTo=/library');
		await page.locator('input[name=email]').fill(`${username}@example.com`);
		await page.locator('input[name=password]').fill('wrong-password');
		await page.getByRole('button', { name: 'Sign in' }).click();
		await expect(page.getByRole('alert')).toHaveText('Wrong e-mail or password.');
		await expect(page.locator('input[name=email]')).toHaveValue(`${username}@example.com`);
		await page.locator('input[name=password]').fill('e2e-password-123');
		await page.getByRole('button', { name: 'Sign in' }).click();
		await expect(page).toHaveURL('/library');
	});

	test('a taken username is reported, the fields kept', async ({ page, context }) => {
		const { username } = await signUp(page);
		await context.clearCookies();
		await page.goto('/signup');
		await page.locator('input[name=email]').fill(`other_${username}@example.com`);
		await page.locator('input[name=username]').fill(username);
		await page.locator('input[name=password]').fill('e2e-password-123');
		await page.getByRole('button', { name: 'Create my account' }).click();
		await expect(page.getByRole('alert')).toHaveText('This username is taken.');
		await expect(page.locator('input[name=username]')).toHaveValue(username);
	});
});

test('a long press on any work opens its status menu, or adds it (#151)', async ({ page }) => {
	const user = await signUp(page);
	const show = `E2E Menu ${unique()}`;
	const showId = await seedMedia('tv', show, 10);
	await seedInProgress(user.id, showId);

	// Library grid: a right click (a long press on touch screens) opens the "Reprendre" menu
	await page.goto('/library');
	const card = page.locator(`a[href="/media/${showId}"]`).first();
	await card.click({ button: 'right' });
	const menu = page.getByRole('dialog', { name: `Status of ${show}` });
	await menu.getByRole('button', { name: 'Paused' }).click();
	await expect(menu).toBeHidden();
	await page.reload();
	await page.locator(`a[href="/media/${showId}"]`).first().click({ button: 'right' });
	await expect(menu.getByRole('button', { name: 'In progress' })).toBeVisible();
	await expect(menu.getByRole('button', { name: 'Paused' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(menu).toBeHidden();

	// A search result not in the library: the menu adds it
	const book = `E2E Menu Book ${unique()}`;
	const bookId = await seedMedia('book', book, 300);
	await page.goto(`/search?q=${encodeURIComponent(book)}`);
	await page.locator(`a[href="/media/${bookId}"]`).click({ button: 'right' });
	const add = page.getByRole('dialog', { name: `Status of ${book}` });
	await expect(add).toContainText('Add to the library as');
	await add.getByRole('button', { name: 'To read' }).click();
	await expect(add).toBeHidden();
	await expect(page.getByRole('button', { name: `Change the status of ${book}` })).toHaveText(
		/To read/
	);

	// "Add to a list" creates one with the work in it, and takes it out again
	await page.locator(`a[href="/media/${bookId}"]`).click({ button: 'right' });
	await add.getByRole('button', { name: 'Add to a list' }).click();
	const sheet = page.getByRole('dialog', { name: 'Add to a list' });
	await sheet.getByRole('textbox', { name: 'New list' }).fill('E2E holidays');
	await sheet.getByRole('button', { name: 'Create' }).click();
	await expect(sheet.getByRole('checkbox', { name: 'E2E holidays' })).toBeChecked();
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(add).toBeHidden();
	// Opened again, the list is still ticked, and nothing in the menu looked chosen
	await page.locator(`a[href="/media/${bookId}"]`).click({ button: 'right' });
	await expect(add.locator('[data-item]:focus')).toHaveCount(0);
	await add.getByRole('button', { name: 'Add to a list' }).click();
	await expect(sheet.getByRole('checkbox', { name: 'E2E holidays' })).toBeChecked();
	await sheet.getByRole('button', { name: 'Close' }).click();
	await page.goto('/lists');
	await page.getByRole('link', { name: /E2E holidays/ }).click();
	await expect(page.getByText(book).first()).toBeVisible();
});

test('signed out, the work menu offers to sign in (#151)', async ({ page }) => {
	const title = `E2E Menu Out ${unique()}`;
	const id = await seedMedia('book', title, 100);
	await page.goto(`/search?q=${encodeURIComponent(title)}`);
	await page.locator(`a[href="/media/${id}"]`).click({ button: 'right' });
	const menu = page.getByRole('dialog', { name: `Status of ${title}` });
	await expect(menu.getByRole('link', { name: 'Sign in to track' })).toHaveAttribute(
		'href',
		`/login?redirectTo=${encodeURIComponent(`/search?q=${encodeURIComponent(title)}`)}`
	);
	await expect(menu.getByRole('link', { name: 'Open the page' })).toBeVisible();
});

test('journal rows are deleted with an undo, then the whole journal is cleared (#164)', async ({
	page
}) => {
	const user = await signUp(page);
	const mediaId = await seedMedia('book', `Book ${unique()}`, 300);
	const entryId = await seedInProgress(user.id, mediaId);
	await seedProgress(user.id, entryId, 10);
	await seedProgress(user.id, entryId, 20);
	await page.goto(`/media/${mediaId}`);
	const journal = page.locator('section[aria-labelledby="journal-title"]');
	const pages = journal.getByText('Pages 1 – 20');
	await expect(pages).toBeVisible();

	// Deleted, then undone: nothing was sent
	await journal.getByRole('button', { name: 'Options for this journal row' }).first().click();
	await journal.getByRole('button', { name: 'Delete', exact: true }).click();
	await journal.getByRole('button', { name: 'Undo' }).click();
	await expect(journal.getByRole('button', { name: 'Undo' })).toBeHidden();
	await expect(pages).toBeVisible();

	// Deleted for good: both events of the grouped row, the progress stays
	const sent = page.waitForResponse((r) => r.url().includes('?/forgetEvent') && r.ok());
	await journal.getByRole('button', { name: 'Options for this journal row' }).first().click();
	await journal.getByRole('button', { name: 'Delete', exact: true }).click();
	await sent;
	await page.reload();
	await expect(journal.getByText('Started')).toBeVisible();
	await expect(journal.getByText(/^Pages/)).toBeHidden();
	await expect(page.getByRole('slider', { name: 'Page reached' })).toHaveAttribute(
		'aria-valuenow',
		'20'
	);

	await journal.getByRole('button', { name: 'Clear my journal' }).click();
	await journal.getByRole('button', { name: 'Clear it' }).click();
	await expect(journal).toBeHidden();
});

test('the latest progress row can be deleted with the progress it made (#164)', async ({
	page
}) => {
	const user = await signUp(page);
	const mediaId = await seedMedia('book', `Book ${unique()}`, 300);
	const entryId = await seedInProgress(user.id, mediaId);
	await seedProgress(user.id, entryId, 10);
	await seedProgress(user.id, entryId, 20);
	await page.goto(`/media/${mediaId}`);
	const journal = page.locator('section[aria-labelledby="journal-title"]');

	const sent = page.waitForResponse((r) => r.url().includes('?/rewindEvent') && r.ok());
	await journal.getByRole('button', { name: 'Options for this journal row' }).first().click();
	await journal.getByRole('button', { name: 'Delete and go back to the start' }).click();
	await expect(journal.getByText('Deleted, back to the start')).toBeVisible();
	await sent;
	await expect(page.getByRole('slider', { name: 'Page reached' })).toHaveAttribute(
		'aria-valuenow',
		'0'
	);
	await expect(journal.getByText(/^Pages/)).toBeHidden();
	await expect(journal.getByText('Started')).toBeVisible();
});

test('a book switched to chapters mid-read keeps its place, and +1 reads a chapter (#167)', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `Chapters ${unique()}`;
	const mediaId = await seedMedia('book', title, 320);
	const entryId = await seedInProgress(user.id, mediaId);
	await seedProgress(user.id, entryId, 160);

	await page.goto(`/media/${mediaId}`);
	await page.getByRole('button', { name: /^My copy/ }).click();
	const copy = page.getByRole('dialog', { name: 'My copy' });
	await copy.getByRole('button', { name: 'Track by' }).click();
	await copy.getByRole('spinbutton', { name: 'Chapters in this book' }).fill('12');
	await expect(copy.getByText('Your progress becomes chapter 6.')).toBeVisible();
	await copy.getByRole('button', { name: 'Track by chapter' }).click();
	await expect(page.locator('[data-place]')).toHaveText('Chapter 6');

	await page.goto('/');
	await page
		.getByRole('region', { name: 'Continue' })
		.getByRole('button', { name: `+1 chapter for ${title}` })
		.click();
	await expect(page.getByRole('button', { name: `Set the progress of ${title}` })).toContainText(
		'7 / 12'
	);
});

test("a reader's own photo of their book replaces its cover, then is removed", async ({ page }) => {
	const user = await signUp(page);
	const title = `Photo ${unique()}`;
	const mediaId = await seedMedia('book', title, 200);
	await seedInProgress(user.id, mediaId);

	await page.goto(`/media/${mediaId}`);
	// A 1x1 PNG: cropped to a 2:3 JPEG in the browser before it is sent
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
		'base64'
	);
	const copy = page.getByRole('dialog', { name: 'My copy' });
	await page.getByRole('button', { name: /^My copy/ }).click();
	await copy
		.getByLabel('Use my photo')
		.setInputFiles({ name: 'copy.png', mimeType: 'image/png', buffer: png });
	await expect(copy.getByLabel('Change my photo')).toBeAttached();
	const cover = page.locator('img[src^="/covers/"]').first();
	await expect(cover).toBeVisible();
	expect(
		(await page.request.get((await cover.getAttribute('src'))!)).headers()['content-type']
	).toBe('image/jpeg');

	// In the library too
	await page.goto('/library');
	await expect(page.locator('img[src^="/covers/"]').first()).toBeVisible();

	await page.goto(`/media/${mediaId}`);
	await page.getByRole('button', { name: /^My copy/ }).click();
	await copy.getByRole('button', { name: 'Remove it' }).click();
	await expect(copy.getByLabel('Use my photo')).toBeAttached();
	await expect(page.locator('img[src^="/covers/"]')).toHaveCount(0);
});

test('the page count is changed in place, under the page reached', async ({ page }) => {
	const user = await signUp(page);
	const mediaId = await seedMedia('book', `Count ${unique()}`, 300);
	await seedProgress(user.id, await seedInProgress(user.id, mediaId), 150);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/media/${mediaId}`);
	const card = page.locator('form#entry');
	const count = card.getByRole('button', { name: /^Number of pages/ });
	const field = card.getByRole('textbox', { name: 'Number of pages' });
	await expect(count).toHaveText('of 300 · 50%');
	// Two tap areas, one under the other
	const above = (await card.getByRole('button', { name: /^Type the page/ }).boundingBox())!;
	expect((await count.boundingBox())!.y).toBeGreaterThanOrEqual(above.y + above.height);

	await count.click();
	await field.fill('600');
	await field.press('Enter');
	await expect(count).toHaveText('of 600 · 25%');
	// Below the page reached: refused, the book is not finished by a typo
	await count.click();
	await field.fill('60');
	await field.press('Enter');
	await expect(page.getByText('You are already at page 150')).toBeVisible();
	await page.reload();
	await expect(count).toHaveText('of 600 · 25%');
	await expect(card.locator('[data-place]')).toHaveText('Page 150');
});

test('the reader marks where chapters end, on a book without a table of contents', async ({
	page
}) => {
	const user = await signUp(page);
	const mediaId = await seedMedia('book', `Marks ${unique()}`, 400);
	await seedProgress(user.id, await seedInProgress(user.id, mediaId), 88);
	await page.goto(`/media/${mediaId}`);
	const card = page.locator('form#entry');
	const ruler = card.getByRole('slider', { name: 'Page reached' });

	// "My chapter ends here": on the ruler, the next one starting there
	await card.getByRole('button', { name: 'End of chapter' }).click();
	await expect(card.getByText('Chapter 1 done, saved')).toBeVisible();
	await expect(card.getByRole('button', { name: 'Chapter 2 starts here' })).toBeVisible();
	await expect(ruler.getByText('Chapter 2')).toBeVisible();
	await expect(card.getByRole('button', { name: 'End of chapter' })).toHaveCount(0);

	// Undone: nothing is left of it
	await card.getByRole('button', { name: 'Undo' }).click();
	await expect(card.getByRole('button', { name: 'Chapter 1 since the beginning' })).toBeVisible();
	await page.reload();
	await expect(ruler.getByText('Chapter 2')).toHaveCount(0);

	// Started mid-book: the number is the reader's to give
	await card.getByRole('button', { name: 'Chapter 1 since the beginning' }).click();
	const sheet = page.getByRole('dialog', { name: 'My chapters' });
	await sheet.getByLabel('I am in chapter').fill('5');
	await sheet.getByLabel('I am in chapter').press('Enter');
	await card.getByRole('button', { name: 'End of chapter' }).click();
	await expect(card.getByRole('button', { name: 'Chapter 6 starts here' })).toBeVisible();

	// Dragged with the mouse, the ruler ticks along, falls into the notch of the page it stops on
	// (let go 2 px past it) and saves it
	await page.evaluate(() => {
		const w = window as unknown as { ticks: number };
		w.ticks = 0;
		navigator.vibrate = () => !!++w.ticks;
	});
	const saved = page.waitForResponse((r) => r.url().includes('?/place') && r.ok());
	const box = (await ruler.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + 30);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2 - 122, box.y + 30, { steps: 5 });
	expect(await ruler.evaluate((e) => e.scrollLeft)).toBe(650);
	expect(await page.evaluate(() => (window as unknown as { ticks: number }).ticks)).toBeGreaterThan(
		0
	);
	await page.mouse.up();
	await expect.poll(() => ruler.evaluate((e) => e.scrollLeft)).toBe(648);
	await saved;
	await expect(card.locator('[data-place]')).toHaveText('Page 108');
	await expect(card.getByRole('button', { name: 'Chapter 6 since p. 88' })).toBeVisible();

	// A mark that was wrong goes
	await card.getByRole('button', { name: 'Chapter 6 since p. 88' }).click();
	await expect(sheet.getByText('up to p. 88')).toBeVisible();
	await sheet.getByRole('button', { name: 'Remove the end of chapter 5' }).click();
	await expect(card.getByText('Mark removed, saved')).toBeVisible();
	await expect(ruler.getByText('Chapter 6')).toHaveCount(0);
});

test('a book goes from chapter to chapter with those of an EPUB, by name', async ({ page }) => {
	const user = await signUp(page);
	const title = `Epub ${unique()}`;
	const mediaId = await seedMedia('book', title, 200);
	await seedInProgress(user.id, mediaId);
	await page.goto(`/media/${mediaId}`);
	const card = page.locator('form#entry');
	const reached = card.locator('[data-place]');

	// The names and places of the chapters come from the file, read in the browser
	const doc = (id: string) => `<li><a href="text/${id}.xhtml">Chapter ${id} tale</a></li>`;
	const ids = ['1', '2', '3', '4'];
	const epub = zipOf({
		'META-INF/container.xml': container,
		'OEBPS/book.opf': opf(ids, '<item id="nav" properties="nav" href="nav.xhtml"/>'),
		'OEBPS/nav.xhtml': `<nav epub:type="toc"><ol>${ids.map(doc).join('')}</ol></nav>`,
		...Object.fromEntries(ids.map((id) => [`OEBPS/text/${id}.xhtml`, 'x'.repeat(500)]))
	});
	await card.getByRole('button', { name: /^My copy/ }).click();
	const copy = page.getByRole('dialog', { name: 'My copy' });
	await copy.getByLabel('Get the chapters from my EPUB').setInputFiles({
		name: 'book.epub',
		mimeType: 'application/epub+zip',
		buffer: Buffer.from(await epub.arrayBuffer())
	});
	await expect(copy.getByText('4, from my EPUB')).toBeVisible();
	await copy.getByRole('button', { name: 'Close' }).click();

	// Done with a chapter: to the start of the next one
	await expect(card.getByRole('button', { name: 'Chapter 1 of 4' })).toBeVisible();
	await card.getByRole('button', { name: 'Chapter done' }).click();
	await expect(reached).toHaveText('Page 50');
	await expect(card.getByText('+50 pages, saved')).toBeVisible();

	// Any chapter by its name, then a page typed in place, then what an e-reader shows
	await card.getByRole('button', { name: 'Chapter 2 of 4' }).click();
	const sheet = page.getByRole('dialog', { name: 'Which chapter did you finish?' });
	await sheet.getByRole('button', { name: 'Read up to chapter 3, tale' }).click();
	await expect(reached).toHaveText('Page 150');
	await reached.click();
	await card.getByRole('textbox', { name: 'Type the page' }).fill('110');
	await card.getByRole('textbox', { name: 'Type the page' }).press('Enter');
	await expect(card.getByRole('button', { name: 'Chapter 3 of 4' })).toBeVisible();
	await card.getByRole('button', { name: 'Chapter 3 of 4' }).click();
	await sheet.getByLabel('My e-reader shows').fill('80');
	await sheet.getByRole('button', { name: 'OK', exact: true }).click();
	await expect(reached).toHaveText('Page 160');

	// The last one ends the book; the undo is still there
	await card.getByRole('button', { name: 'Book done' }).click();
	await expect(card.getByText(/pages, saved/)).toBeVisible();
	await expect(page.locator('select[name=status]')).toHaveValue('completed');
	await card.getByRole('button', { name: 'Undo' }).click();
	await expect(page.locator('select[name=status]')).toHaveValue('in_progress');
	await page.reload();
	await expect(page.locator('select[name=status]')).toHaveValue('in_progress');
});

test('a scanned or typed ISBN opens the book it is an edition of', async ({ page }) => {
	const mediaId = await seedMedia('book', `Scan ${unique()}`, 200);
	const isbn = await seedIsbn(mediaId);
	await page.goto('/');
	await page.getByRole('button', { name: 'Scan a book' }).click();
	const sheet = page.getByRole('dialog', { name: 'Scan the bar code' });
	// No camera here: the number under the bars
	await expect(sheet).toContainText('Type the number');
	await sheet.getByRole('textbox', { name: 'ISBN' }).fill('4006381333931');
	await sheet.getByRole('button', { name: 'Find' }).click();
	await expect(sheet).toContainText('not a book');
	await sheet.getByRole('textbox', { name: 'ISBN' }).fill(isbn);
	await sheet.getByRole('button', { name: 'Find' }).click();
	await expect(page).toHaveURL(`/media/${mediaId}?isbn=${isbn}`);
});

test('a slow list slips into its home shelf without moving the cards on screen', async ({
	page
}) => {
	const user = await signUp(page);
	const run = unique();
	const book = await seedMedia('book', `E2E Liked book ${run}`, 300);
	const film = await seedMedia('movie', `E2E Liked film ${run}`, 1);
	await seedMaker(book, 'openlibrary', `author-${run}`);
	await seedMaker(film, 'tmdb', `maker-${run}`);
	await seedInProgress(user.id, book);
	await seedInProgress(user.id, film);
	await cacheAuthor(`author-${run}`, 'Early', 14);
	const queues = await startQueues();
	try {
		// `vite preview` holds a compressed page back until every list has arrived
		await page.setExtraHTTPHeaders({ 'accept-encoding': 'identity' });
		// The page is only loaded once every list has arrived
		await page.goto('/', { waitUntil: 'commit' });
		const shelf = page.getByRole('region', { name: 'Coming soon' });
		const titles = async () =>
			(await shelf.getByRole('listitem').allInnerTexts()).map(
				(t) => t.match(/(Early|Late) \d+/)?.[0]
			);
		await expect(shelf.getByRole('link', { name: 'Early 1 By' })).toBeVisible();
		await shelf.scrollIntoViewIfNeeded();
		const place = () => shelf.getByRole('link', { name: 'Early 3 By' }).boundingBox();
		const [before, box] = [await titles(), await place()];
		expect(before.length).toBeGreaterThanOrEqual(14);
		await queues.answerMaker(`maker-${run}`, 'Late', 2);
		await expect(shelf.getByRole('link', { name: 'Late 1 By' })).toBeAttached();
		const after = await titles();
		const at = after.indexOf('Late 1');
		expect(at).toBeGreaterThan(3);
		// Beyond the row's edge, yet before the works nobody has seen
		await expect(shelf.getByRole('link', { name: 'Late 1 By' })).not.toBeInViewport();
		// A shelf holds 18 works; popular ones may be cached in a reused database
		expect(after).toEqual(
			[...before.slice(0, at), 'Late 1', 'Late 2', ...before.slice(at)].slice(0, 18)
		);
		expect(await place()).toEqual(box);
		if (process.env.E2E_SHOTS)
			await shelf.screenshot({ path: `${process.env.E2E_SHOTS}/coming-soon.png` });
	} finally {
		await queues.stop();
	}
});

test('the calendar lists what came out this week, marked seen and undone in place', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `E2E Late ${unique()}`;
	const id = await seedMedia('tv', title, 4);
	await seedEpisodes(id, 1, 2);
	await seedInProgress(user.id, id);
	await page.goto('/calendar');
	await expect(page.getByRole('heading', { name: 'Out this week, not seen yet' })).toBeVisible();
	await page.getByRole('button', { name: `Mark ${title} S1E1 as seen` }).click();
	await page.getByRole('button', { name: `Undo the last +1 on ${title}` }).click();
	await page.getByRole('button', { name: `Mark ${title} S1E1 as seen` }).click();
	await expect(page.getByRole('button', { name: `Undo the last +1 on ${title}` })).toBeVisible();
	await page.reload();
	await expect(page.getByText(title)).toHaveCount(0);
});

test('the library loads on while scrolling, and "select all" covers what is not loaded', async ({
	page
}) => {
	const user = await signUp(page);
	const run = unique();
	for (let i = 0; i < 65; i++)
		await seedPlanned(user.id, await seedMedia('movie', `E2E Many ${i} ${run}`, 1));
	await page.goto('/library?type=movie');
	const cards = page.locator('main a[href^="/media/"]');
	await expect(cards).toHaveCount(60);
	await cards.last().scrollIntoViewIfNeeded();
	await expect(cards).toHaveCount(65);
	// Back from a work: the whole list is still there
	await cards.last().click();
	await expect(page).toHaveURL(/\/media\/\d+/);
	await page.goBack();
	await expect(cards).toHaveCount(65);

	await page.goto('/library');
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await page.getByRole('checkbox', { name: 'Select all (65)' }).check();
	const bar = page.getByRole('toolbar');
	await bar.getByRole('combobox', { name: 'Status' }).selectOption('paused');
	await bar.getByRole('button', { name: 'Apply' }).first().click();
	await expect(bar).toBeHidden();
	await page.goto('/library?status=paused');
	await expect(page.getByRole('link', { name: 'Paused 65' })).toBeVisible();
});

test('library filters are saved as a view, and unrated works are rated one by one', async ({
	page
}) => {
	const user = await signUp(page);
	const run = unique();
	const titles = [`E2E First ${run}`, `E2E Second ${run}`];
	for (const t of titles) await seedPlanned(user.id, await seedMedia('movie', t, 1));
	await page.goto('/library?type=movie&status=planned');
	await page.getByRole('button', { name: 'Save this filter' }).click();
	const sheet = page.getByRole('dialog', { name: 'Save this filter' });
	await sheet.getByRole('textbox').fill('Film night');
	await sheet.getByRole('button', { name: 'Save' }).click();
	const views = page.getByRole('navigation', { name: 'Saved views' });
	await expect(views.getByRole('link', { name: 'Film night' })).toBeVisible();
	await page.goto('/library');
	await views.getByRole('link', { name: 'Film night' }).click();
	await expect(page).toHaveURL('/library?type=movie&status=planned');
	// What is on is taken off by a second tap
	await views.getByRole('link', { name: 'Film night' }).click();
	await expect(page).toHaveURL('/library');
	const types = page.getByRole('navigation', { name: 'Filter by type' });
	await types.getByRole('link', { name: 'Movies' }).click();
	await expect(page).toHaveURL('/library?type=movie');
	await types.getByRole('link', { name: 'Movies' }).click();
	await expect(page).toHaveURL('/library');
	await views.getByRole('link', { name: 'Film night' }).click();
	await expect(page).toHaveURL('/library?type=movie&status=planned');

	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await page.getByRole('checkbox', { name: 'Select all (2)' }).check();
	await page.getByRole('combobox', { name: 'Status' }).selectOption('completed');
	await page.getByRole('button', { name: 'Apply' }).first().click();
	await page.getByRole('button', { name: 'Delete the view “Film night”' }).click();
	await expect(views).toBeHidden();

	await page.goto('/library');
	await page.getByRole('link', { name: 'Not rated 2' }).click();
	await page.getByRole('link', { name: 'Rate one by one' }).click();
	await expect(page.getByText('1 of 2')).toBeVisible();
	await page.getByRole('button', { name: '4 stars out of 5', exact: true }).click();
	await expect(page.getByText('2 of 2')).toBeVisible();
	await page.getByRole('button', { name: 'Skip' }).click();
	await expect(page.getByText('1 work rated')).toBeVisible();
	await page.goto('/library?unrated');
	await expect(page.getByRole('link', { name: 'Not rated 1' })).toBeVisible();
});

test('a ranked list is reordered by its grip, or by typing a rank', async ({ page }) => {
	const user = await signUp(page);
	const run = unique();
	const names = ['A', 'B', 'C'].map((n) => `E2E Rank ${n} ${run}`);
	const list = await seedRankedList(
		user.id,
		await Promise.all(names.map((t) => seedMedia('movie', t, 1)))
	);
	await page.goto(`/lists/${list}`);
	const ranks = async () =>
		(await page.locator('main ol li a p:first-child').allTextContents()).map(
			(t) => t.split(' ')[2]
		);
	expect(await ranks()).toEqual(['A', 'B', 'C']);
	const grip = (n: number) => page.locator('[data-grip]').nth(n);
	const saved = () =>
		page.waitForResponse((r) => r.url().includes('?/move') && r.ok(), { timeout: 3000 });
	await expect(async () => {
		// The page is hydrated once a drag takes
		const [from, to] = [await grip(0).boundingBox(), await grip(2).boundingBox()];
		const done = saved();
		await page.mouse.move(from!.x + 8, from!.y + 8);
		await page.mouse.down();
		await page.mouse.move(to!.x + 8, to!.y + 8, { steps: 8 });
		await page.mouse.up();
		await done;
	}).toPass();
	await expect.poll(ranks).toEqual(['B', 'C', 'A']);
	const typed = saved();
	await page.getByRole('spinbutton', { name: `Rank of ${names[0]}` }).fill('1');
	await page.keyboard.press('Tab');
	await typed;
	await page.reload();
	expect(await ranks()).toEqual(['A', 'B', 'C']);
});

test('the media page keeps its sections at hand while scrolling', async ({ page }) => {
	const user = await signUp(page);
	const id = await seedMedia('tv', `E2E Sections ${unique()}`, 30);
	await seedEpisodes(id, 30);
	await seedProgress(user.id, await seedInProgress(user.id, id), 3);
	await page.goto(`/media/${id}`);
	const nav = page.getByRole('navigation', { name: 'Sections of the page' });
	const journal = nav.getByRole('link', { name: 'Journal' });
	await journal.click();
	await expect(journal).toHaveAttribute('aria-current', 'true');
	await expect(nav).toBeInViewport();
	await expect(page).toHaveURL(`/media/${id}`);
});

test('"Seen" on a release notification marks what it announced, no more', async ({ page }) => {
	const user = await signUp(page);
	const id = await seedMedia('tv', `E2E Push ${unique()}`, 10);
	await seedEpisodes(id, 10);
	const entryId = await seedInProgress(user.id, id);
	// What the service worker posts when the button is tapped
	const seen = (to: number) =>
		page.evaluate(
			async (body) => {
				const res = await fetch('/entry/seen', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body)
				});
				return res.status;
			},
			{ entryId, to, count: 1 }
		);
	await page.goto('/lists');
	expect(await seen(1)).toBe(200);
	expect(await seen(5)).toBe(409);
	expect(await seen(2)).toBe(200);
	await page.goto('/library');
	await expect(page.locator(`a[href="/media/${id}"]`).first()).toContainText('2');
});

test('the bell tells about a new follower until it is opened', async ({ page, browser }) => {
	const me = await signUp(page);
	const other = await (await browser.newContext()).newPage();
	const fan = await signUp(other);
	await other.goto(`/u/${me.username}`);
	await other.getByRole('button', { name: 'Follow', exact: true }).click();
	await expect(other.getByRole('button', { name: 'Following' })).toBeVisible();
	await other.context().close();

	await page.goto('/library');
	await page.getByRole('link', { name: 'Notifications, 1 new' }).click();
	await expect(page.getByRole('link', { name: `${fan.username} follows you` })).toBeVisible();
	await expect(page.getByText('New', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
	await page.goto('/settings/notifications');
	const saved = page.waitForResponse((r) => r.url().includes('?/social') && r.ok());
	await page.getByRole('checkbox', { name: 'New followers' }).uncheck();
	await saved;
	await page.goto('/notifications');
	await expect(page.getByText('Nothing yet.')).toBeVisible();
});

test('the calendar has a private address other apps follow, until it is turned off', async ({
	page,
	browser
}) => {
	const user = await signUp(page);
	const title = `E2E Agenda ${unique()}`;
	const id = await seedMedia('tv', title, 3);
	await seedEpisodes(id, 1, 2);
	await seedInProgress(user.id, id);
	await page.goto('/settings/notifications');
	await page.getByRole('button', { name: 'Create my address' }).click();
	const address = await page
		.getByRole('textbox', { name: 'Address of your calendar' })
		.inputValue();
	const anonymous = await browser.newContext();
	const feed = await anonymous.request.get(address);
	expect(feed.headers()['content-type']).toContain('text/calendar');
	expect(await feed.text()).toContain(`SUMMARY:${title}`);
	await page.getByRole('button', { name: 'Turn it off' }).click();
	await expect(page.getByRole('button', { name: 'Create my address' })).toBeVisible();
	expect((await anonymous.request.get(address)).status()).toBe(404);
	await anonymous.close();
});

test('several +1 in a row stay on the same card of the home row', async ({ page }) => {
	// Compressed, the preview server would hold the page back until its last list (no worker here)
	await page.setExtraHTTPHeaders({ 'accept-encoding': 'identity' });
	const user = await signUp(page);
	const run = unique();
	const [first, second] = [`E2E Row A ${run}`, `E2E Row B ${run}`];
	const id = await seedMedia('tv', first, 50);
	await seedInProgress(user.id, id);
	await seedInProgress(user.id, await seedMedia('tv', second, 50));
	await page.goto('/');
	const cards = page.locator('[data-entry]');
	await expect(cards.nth(1)).toContainText(first);
	for (let i = 1; i <= 3; i++) {
		const saved = page.waitForResponse((r) => r.url().includes('__data.json'));
		await cards.nth(1).getByRole('button', { name: /^\+1/ }).click();
		await saved;
		await expect(cards.nth(1)).toContainText(first);
	}
	await expect(cards.nth(1)).toContainText('3');
	// The next visit puts it first
	await page.reload();
	await expect(cards.first()).toContainText(first);
});

test('lifting the finger after a long press never picks what opened under it', async ({
	browser
}) => {
	const context = await browser.newContext({
		viewport: { width: 390, height: 664 },
		isMobile: true,
		hasTouch: true
	});
	const page = await context.newPage();
	const user = await signUp(page);
	const id = await seedMedia('tv', `E2E Lift ${unique()}`, 10);
	await seedInProgress(user.id, id);
	await page.goto('/library');
	const card = page.locator(`a[href="/media/${id}"]`).first();
	await expect(card).toBeVisible();
	// Near the bottom of the poster: the menu has no room but over it
	const box = (await card.boundingBox())!;
	const at = { x: box.x + 60, y: Math.min(box.y + box.height, 560) - 20 };
	const cdp = await context.newCDPSession(page);
	const touch = (type: 'touchStart' | 'touchEnd') =>
		cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchStart' ? [at] : [] });
	await touch('touchStart');
	const menu = page.getByRole('dialog', { name: /^Status of/ });
	await expect(menu.getByRole('button', { name: 'Paused' })).toBeVisible();
	await expect
		.poll(() => page.evaluate((p) => !!document.elementFromPoint(p.x, p.y)?.closest('button'), at))
		.toBe(true);
	await touch('touchEnd');
	await page.waitForTimeout(400);
	await expect(menu).toBeVisible();
	await menu.getByRole('button', { name: 'Paused' }).tap();
	await expect(menu).toBeHidden();
	await context.close();
});

test('back on the home page, the posters already shown are there at once', async ({ page }) => {
	// Compressed, the preview server would hold the page back until its last list (no worker here)
	await page.setExtraHTTPHeaders({ 'accept-encoding': 'identity' });
	const body = await readFile('static/icons/icon-192.png');
	await page.route('https://image.tmdb.org/**', (route) =>
		route.fulfill({ body, contentType: 'image/png' })
	);
	const user = await signUp(page);
	const ids: number[] = [];
	for (let n = 1; n <= 5; n++) {
		const id = await seedMedia('movie', `E2E Back ${n} ${unique()}`, 1);
		await seedPoster(id, `https://image.tmdb.org/t/p/w342/e2e-${id}.jpg`);
		await seedPlanned(user.id, id);
		ids.push(id);
	}
	await page.goto('/');
	const shelf = page.getByRole('region', { name: 'Your to-watch list' });
	await shelf.scrollIntoViewIfNeeded();
	const posters = shelf.locator('img[data-poster]');
	await expect(posters).toHaveCount(5);
	for (let n = 0; n < 5; n++) await expect(posters.nth(n)).toHaveCSS('opacity', '1');
	await shelf.locator(`a[href="/media/${ids[0]}"]`).click();
	await expect(page).toHaveURL(`/media/${ids[0]}`);
	await expect(shelf).toBeHidden();
	// Every frame from the return on: the posters are never missing nor fading in
	await page.evaluate(() => {
		const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
		const look = () => {
			const row = document.querySelector('section[aria-labelledby="planned"]');
			if (row)
				seen.push(
					[...row.querySelectorAll('img[data-poster]')]
						.map((img) => getComputedStyle(img).opacity)
						.join(' ')
				);
			requestAnimationFrame(look);
		};
		look();
	});
	await page.goBack();
	await expect(posters).toHaveCount(5);
	await page.waitForTimeout(500);
	const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
	expect([...new Set(seen)]).toEqual(['1 1 1 1 1']);
});

test('a placeholder the page has overtaken does not stay on screen', async ({ page }) => {
	const user = await signUp(page);
	const title = `Movie ${unique()}`;
	const mediaId = await seedMedia('movie', title, 1);
	await seedInProgress(user.id, mediaId);
	await page.goto('/library');
	// The browser is late to run the placeholder's transition: the page arrives before
	await page.evaluate(() => {
		const start = document.startViewTransition.bind(document);
		let first = true;
		document.startViewTransition = ((update: () => Promise<void>) => {
			if (!first) return start(update);
			first = false;
			const run = new Promise((r) => setTimeout(r, 900)).then(update);
			(window as unknown as { late: Promise<void> }).late = run;
			return { ready: run, finished: run, updateCallbackDone: run };
		}) as typeof document.startViewTransition;
	});
	await page.route('**/__data.json*', async (route) => {
		await new Promise((r) => setTimeout(r, 400));
		await route.continue();
	});
	await page.locator(`main a[href="/media/${mediaId}"]`).first().click();
	const heading = page.getByRole('heading', { name: title });
	await expect(heading).toBeVisible();
	await page.evaluate(() => (window as unknown as { late: Promise<void> }).late);
	await page.waitForTimeout(200);
	await expect(heading).toBeVisible();
	await page.goBack();
	await expect(page.locator(`main a[href="/media/${mediaId}"]`).first()).toBeVisible();
});

test('an episode picture in the history leaves room for its title and menu', async ({ page }) => {
	const user = await signUp(page);
	const title = `E2E Show ${unique()}`;
	const mediaId = await seedMedia('tv', title, 3);
	const [first] = await seedEpisodes(mediaId, 3);
	await seedStill(first, '/icons/icon-512.png');
	await seedProgress(user.id, await seedInProgress(user.id, mediaId), 1);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/history');
	const row = page.getByRole('listitem').filter({ hasText: title });
	expect((await row.locator('img').boundingBox())!.width).toBe(96);
	const label = (await row.getByText('S1E1 · Episode 1').boundingBox())!;
	expect(label.width).toBeGreaterThan(150);
	const menu = (await row.getByRole('button', { name: 'Options for this row' }).boundingBox())!;
	expect(menu.x + menu.width).toBeLessThanOrEqual(390);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('a movie added as already seen asks when for a moment, an old one is undated', async ({
	page
}) => {
	await signUp(page);
	const day = (daysAgo: number) =>
		new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
	const add = async (release: string) => {
		const mediaId = await seedMedia('movie', `E2E Movie ${unique()}`, 1, 100);
		await seedRelease(mediaId, release);
		await page.goto(`/media/${mediaId}`);
		await page.locator('button[value=completed]').click();
	};
	const when = page.getByRole('group', { name: 'When did you watch it?' });
	const choice = (name: string) => when.getByRole('button', { name, exact: true });

	// Out for years: seen on an unknown day, so nothing counts for today
	await add('2010-07-21');
	await expect(when).toContainText('Watched, no date');
	// Only what it could be instead
	await expect(when.getByRole('button')).toHaveText(['Today', 'Other…']);
	const card = page.locator('form#entry');
	const height = (await card.boundingBox())!.height;
	// How the card looks on every frame while it leaves
	await card.evaluate((el) => {
		const seen: { faded: boolean; heights: number[] } = { faded: false, heights: [] };
		Object.assign(window, { seen });
		const look = () => {
			const button = [...el.querySelectorAll('button')].find((b) =>
				b.textContent.includes('rewatched')
			);
			const opacity = button ? Number(getComputedStyle(button.parentElement!).opacity) : 1;
			if (opacity > 0 && opacity < 1) seen.faded = true;
			seen.heights.push(el.getBoundingClientRect().height);
			requestAnimationFrame(look);
		};
		look();
	});
	// It leaves on its own, moving nothing; the date stays a tap away
	await expect(when).toBeHidden({ timeout: 8000 });
	await expect(page.getByRole('button', { name: 'I rewatched it' })).toBeVisible();
	await page.waitForTimeout(500);
	const { faded, heights } = await page.evaluate(
		() => (window as unknown as { seen: { faded: boolean; heights: number[] } }).seen
	);
	expect(faded).toBe(true);
	expect(Math.max(...heights)).toBe(height);
	expect(Math.min(...heights)).toBe(height);
	await expect(page.getByRole('button', { name: 'Watched (date unknown)' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Watched (date unknown)' })).toBeVisible();
	await expect(when).toBeHidden();

	// Just out: today, corrected on the spot
	await add(day(20));
	await expect(when).toContainText('Watched today');
	await choice('No date').click();
	await expect(when).toContainText('Watched, no date');
	// Another date: the question waits behind the sheet, then has its answer
	await choice('Other…').click();
	const sheet = page.getByRole('dialog', { name: 'When did you watch it?' });
	await page.waitForTimeout(6500);
	await expect(when).toBeAttached();
	await sheet.getByRole('button', { name: 'At release' }).click();
	await expect(when).toBeHidden();
	await expect(page.getByRole('button', { name: /^Watched at release/ })).toBeVisible();
});

test('a movie added from the quick add is rated and dated there, without leaving it', async ({
	page
}) => {
	await signUp(page);
	const title = `E2E Movie ${unique()}`;
	const mediaId = await seedMedia('movie', title, 1, 100);
	await seedRelease(mediaId, '2010-07-21');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/library');
	await page.getByRole('button', { name: 'Add a work' }).click();
	const panel = page.getByRole('dialog', { name: 'Add a work' });
	await panel.getByRole('searchbox').fill(title);
	await panel.getByRole('button', { name: title }).click();
	const stars = panel.getByRole('group', { name: 'Star rating' });
	const place = await stars.boundingBox();
	await panel.getByRole('button', { name: 'Seen', exact: true }).click();

	// Seen long ago, so not today; the stars have not moved, and rate the work just added
	const when = panel.getByRole('group', { name: 'When did you watch it?' });
	await expect(when).toContainText('Watched, no date');
	expect(await stars.boundingBox()).toEqual(place);
	await expect(panel.getByRole('button', { name: 'Rewatch' })).toBeHidden();
	const score = () => page.request.get(`/entry?media=${mediaId}`).then((r) => r.text());
	const star = (n: number) => stars.getByRole('button', { name: `${n} stars out of 5` });
	await star(3).click();
	await expect.poll(score).toMatch(/"score":60/);
	// The same star again clears it, as everywhere
	await star(3).click();
	await expect.poll(score).toMatch(/"score":null/);
	await star(4).click();
	await expect.poll(score).toMatch(/"score":80/);
	await when.getByRole('button', { name: 'Today' }).click();
	await expect(when).toContainText('Watched today');
	// A date given in the sheet, over the panel, answers the question
	await when.getByRole('button', { name: 'Other…' }).click();
	await page
		.getByRole('dialog', { name: 'When did you watch it?' })
		.getByRole('button', { name: 'At release' })
		.click();
	await expect(when).toBeHidden();
	await expect(panel).toContainText('Watched at release');

	// Kept, and nothing left to ask on the next page
	await panel.getByRole('link', { name: 'Open the page' }).click();
	await expect(page).toHaveURL(`/media/${mediaId}`);
	await expect(page.getByRole('button', { name: /^Watched at release/ })).toBeVisible();
	await expect(page.locator('form#entry input[name="score"]')).toHaveValue('4');
	await page.getByRole('link', { name: 'Library' }).first().click();
	await expect(page).toHaveURL('/library');
	await expect(page.getByRole('status').filter({ hasText: 'Rate it' })).toBeHidden();
});

test('the quick start opens on classics to tap, rated together', async ({ page }) => {
	const user = await signUp(page);
	const works: { id: number; title: string }[] = [];
	for (const n of [1, 2, 3]) {
		const title = `E2E Classic ${n} ${unique()}`;
		works.push({ id: await seedMedia('movie', title, 1), title });
	}
	await cacheClassics(works);
	const entries = () =>
		Promise.all(works.map((w) => entryOf(user.id, w.id))).then((e) => e.map((x) => x?.score));
	await page.setViewportSize({ width: 390, height: 664 });
	await page.goto('/start?go=1&types=movie');
	const tile = (n: number) => page.getByRole('button', { name: works[n].title });
	for (const n of [0, 1, 2]) await tile(n).click();
	// Tapped by mistake: taken back
	await tile(1).click();
	await expect(tile(1)).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByText('2 added')).toBeVisible();
	await expect.poll(entries).toEqual([null, undefined, null]);

	await page.getByRole('button', { name: 'Rate my 2 works' }).click();
	const card = page.locator('article');
	await expect(card.locator('h2')).toHaveText(works[0].title);
	// The bar at the bottom covers nothing of the card, on a small phone too
	const bar = page.getByRole('button', { name: 'No rating' });
	const [box, below] = [await card.boundingBox(), await bar.boundingBox()];
	expect(box!.y + box!.height).toBeLessThanOrEqual(below!.y);
	// Slid a little to the left: half a star less
	await slide(page, card.getByRole('button', { name: '4 stars out of 5' }), -0.5);
	await page.getByRole('button', { name: 'Next', exact: true }).click();
	await expect(card.locator('h2')).toHaveText(works[2].title);
	// Back to the one before, rating kept
	await page.getByRole('button', { name: 'Back' }).click();
	await expect(card.locator('h2')).toHaveText(works[0].title);
	await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeVisible();
	await expect.poll(entries).toEqual([70, undefined, null]);
	await page.getByRole('button', { name: 'Skip ratings' }).click();
	await expect(page.getByRole('heading', { name: 'Quick start' })).toBeVisible();
});

test('a search result is marked as seen, rated and dated in its row', async ({ page }) => {
	await signUp(page);
	const title = `E2E Show ${unique()}`;
	const id = await seedMedia('tv', title, 10);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/search?q=${encodeURIComponent(title)}`);
	const row = page.getByRole('listitem').filter({ hasText: title });
	await row.getByRole('button', { name: `Add ${title} as “Seen”` }).click();
	await expect(row.getByRole('button', { name: `Change the status of ${title}` })).toHaveText(
		/Seen/
	);
	// Ten episodes were not all seen today: assumed, and corrected on the spot
	const when = row.getByRole('group', { name: 'When did you watch it?' });
	await expect(when).toContainText('Watched, no date');
	const rated = page.waitForResponse((r) => r.url().includes('?/rate') && r.ok());
	await row.getByRole('button', { name: '4 stars out of 5' }).click();
	await rated;
	await when.getByRole('button', { name: 'Today' }).click();
	await expect(when).toContainText('Watched today');
	await expect(when).toBeHidden({ timeout: 8000 });
	await expect(row.getByRole('button', { name: /^Watched on/ })).toBeVisible();
	await row.getByRole('link', { name: title }).click();
	await expect(page).toHaveURL(`/media/${id}`);
	await expect(page.locator('form#entry input[name="score"]')).toHaveValue('4');
});

test('a star gives a whole star wherever it is tapped, a small slide gives halves', async ({
	page
}) => {
	const user = await signUp(page);
	const id = await seedMedia('movie', `E2E Stars ${unique()}`, 1);
	await seedInProgress(user.id, id);
	await page.goto(`/media/${id}`);
	const star = (n: number) =>
		page.getByRole('button', { name: `${n} stars out of 5`, exact: true }).first();
	const saved = (score: number) =>
		expect.poll(() => entryOf(user.id, id).then((e) => e?.score), { timeout: 5000 }).toBe(score);

	// The left edge of the star too
	await star(4).click({ position: { x: 2, y: 8 } });
	await saved(80);
	await slide(page, star(3), 0.5);
	await saved(70);
	await slide(page, star(3), -0.5);
	await saved(50);
	// From the keyboard, the arrows go by halves
	await star(3).focus();
	await page.keyboard.press('ArrowRight');
	await saved(60);
});

test('a browser in French gets the app in French, until another language is picked', async ({
	browser
}) => {
	const page = await (await browser.newContext({ locale: 'fr-FR' })).newPage();
	// Compressed, the preview server would hold the home page back until its last list (no worker here)
	await page.setExtraHTTPHeaders({ 'accept-encoding': 'identity' });
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
	const header = page.locator('header');
	await expect(header.getByRole('link', { name: 'Se connecter' })).toBeVisible();
	await header.getByRole('button', { name: 'English' }).click();
	await expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible();
	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('a finished show speaks of its rating, not of one more episode', async ({ page }) => {
	const user = await signUp(page);
	const id = await seedMedia('tv', `Finished show ${unique()}`, 12);
	await seedInProgress(user.id, id);
	await page.goto(`/media/${id}`);
	const card = page.locator('form', { has: page.locator('select[name=status]') });
	await expect(card.getByRole('button', { name: /^\+1/ })).toBeVisible();
	await card.locator('select[name=status]').selectOption('completed');
	await page.getByRole('button', { name: /^Before today/ }).click();
	await expect(card.getByText('12 episodes', { exact: true })).toBeVisible();
	await expect(card.getByRole('button', { name: /^\+1/ })).toHaveCount(0);
	await expect(card.getByRole('button', { name: 'I rewatched it' })).toBeVisible();
	// Taken back from the same menu, its progress kept
	await card.locator('select[name=status]').selectOption('in_progress');
	await expect(card.getByRole('button', { name: /^\+1/ })).toBeVisible();
	expect((await entryOf(user.id, id))?.progress).toBe(12);
});

test('stats open on everything while finished works have no date, which can be given', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `Undated movie ${unique()}`;
	const id = await seedMedia('movie', title, 1, 100);
	await seedRelease(id, '1994-10-14');
	await seedUndated(user.id, id);

	await page.goto('/stats');
	await expect(page.getByRole('link', { name: 'All time' })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await page.getByRole('link', { name: 'Add dates' }).click();
	const row = page.getByRole('listitem').filter({ hasText: title });
	await row.getByRole('button', { name: /At release/ }).click();
	await expect(row.getByText(/14 Oct 1994/)).toBeVisible();
	// Nothing left without a date: the last 12 months again
	await page.goto('/stats');
	await expect(page.getByRole('link', { name: '12 months' })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(page.getByRole('link', { name: 'Add dates' })).toHaveCount(0);
});

test('the search box offers the full search at once, then what the providers know', async ({
	page
}) => {
	const user = await signUp(page);
	const title = `${unique()}${unique()}`;
	const id = await seedMedia('tv', title, 5);
	// No worker here: the provider's answer is played, a work of the catalogue under its own id
	await page.route(/\/search\/suggest\?.*from=/, (route) => {
		const from = new URL(route.request().url()).searchParams.get('from');
		return route.fulfill({
			json:
				from === 'movie'
					? [
							{
								id: null,
								provider: 'tmdb',
								externalId: '1',
								type: 'movie',
								title: `${title}: the movie`,
								posterUrl: null,
								year: 2019,
								status: null
							}
						]
					: []
		});
	});
	await page.goto('/');
	const box = page.getByRole('combobox', { name: 'Search' });
	const everywhere = page.getByRole('link', { name: `Search “${title}” everywhere` });
	await expect(async () => {
		// Typed before the page is hydrated, it would show nothing
		await box.fill('');
		await box.fill(title);
		await expect(everywhere).toBeVisible({ timeout: 500 });
	}).toPass();
	const options = page.getByRole('option');
	await expect(options).toHaveCount(2);
	await expect(options.nth(1)).toContainText('the movie');
	// Seen, from its row, without leaving the box
	await options
		.nth(0)
		.getByRole('button', { name: /^Add .* as “Seen”/ })
		.click();
	await expect(options.nth(0)).toContainText('Seen');
	await expect.poll(async () => (await entryOf(user.id, id))?.status).toBe('completed');
	await expect(everywhere).toBeVisible();
	await box.press('Enter');
	await expect(page).toHaveURL(`/search?q=${title}`);
});

test('the username is put right as it is typed, and said to be free or taken', async ({
	page,
	context
}) => {
	const { username: taken } = await signUp(page);
	await context.clearCookies();
	await page.goto('/signup');
	const name = page.locator('input[name=username]');
	await expect(page.getByText('Letters, digits and _ only, at least 3.')).toBeVisible();
	const run = unique();
	await expect(page.getByRole('button', { name: 'Show the password' })).toBeVisible();
	await name.pressSequentially(`Léa du ${run}`);
	await expect(name).toHaveValue(`Lea_du_${run}`);
	await expect(page.getByText('Available.')).toBeVisible();
	await name.fill(taken);
	await expect(page.getByText('This username is taken.')).toBeVisible();

	const password = page.locator('input[name=password]');
	await password.fill('e2e-password-123');
	await expect(password).toHaveAttribute('type', 'password');
	await page.getByRole('button', { name: 'Show the password' }).click();
	await expect(password).toHaveAttribute('type', 'text');
	await expect(password).toHaveValue('e2e-password-123');
});

test('an empty list offers works of the library, added and taken out in one tap', async ({
	page
}) => {
	const user = await signUp(page);
	const run = unique();
	for (const n of ['One', 'Two'])
		await seedPlanned(user.id, await seedMedia('movie', `E2E ${n} ${run}`, 1));
	await page.goto('/lists');
	// One way to make a list, not two
	await expect(page.getByRole('heading', { name: 'Make your first list' })).toBeVisible();
	await expect(page.getByRole('button', { name: /list|create/i })).toHaveCount(1);
	await page.locator('input[name=name]').fill('E2E favourites');
	await page.getByRole('button', { name: 'Create' }).click();
	const [one, two] = ['One', 'Two'].map((n) =>
		page.getByRole('button', { name: `E2E ${n} ${run}`, exact: true })
	);
	await one.click();
	await two.click();
	await expect(one).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('ol a')).toHaveCount(2);
	await one.click();
	await expect(one).toHaveAttribute('aria-pressed', 'false');
	await expect(page.locator('ol a')).toHaveCount(1);
	// Next visit: the list, without the suggestions
	await page.reload();
	await expect(page.locator('ol a')).toHaveCount(1);
	await expect(two).toHaveCount(0);
});

test('what is typed before the page is ready is kept when signing up', async ({ page }) => {
	let ready = () => {};
	const held = new Promise<void>((done) => (ready = done));
	await page.route('**/*.js', async (route) => {
		await held;
		await route.continue();
	});
	const name = `e2e_${unique()}`;
	await page.goto('/signup', { waitUntil: 'commit' });
	await page.locator('input[name=email]').fill(`${name}@example.com`);
	await page.locator('input[name=username]').fill(name);
	await page.locator('input[name=password]').fill('e2e-password-123');
	ready();
	await expect(page.getByRole('button', { name: 'Show the password' })).toBeVisible();
	await expect(page.locator('input[name=email]')).toHaveValue(`${name}@example.com`);
	await expect(page.locator('input[name=username]')).toHaveValue(name);
	await expect(page.locator('input[name=password]')).toHaveValue('e2e-password-123');
	await expect(page.getByText('Available.')).toBeVisible();
	await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
});

test.describe('on a touch screen', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 700 } });

	test('every page scrolls with a finger landing on anything, buttons included', async ({
		page
	}) => {
		test.setTimeout(60_000);
		const user = await signUp(page);
		const run = unique();
		const show = await seedMedia('tv', `E2E Scroll ${run}`, 8, 22);
		await seedEpisodes(show, 8);
		await seedInProgress(user.id, show);
		await seedPlanned(user.id, await seedMedia('movie', `E2E Scroll film ${run}`, 1));
		await page.goto('/lists');
		await page.locator('input[name=name]').fill('E2E scroll');
		await page.getByRole('button', { name: 'Create' }).click();
		await expect(page).toHaveURL(/\/lists\/\d+/);
		const list = new URL(page.url()).pathname;
		for (const path of [
			list,
			'/',
			'/lists',
			'/library',
			'/library?view=list',
			`/media/${show}`,
			'/search?q=E2E',
			'/calendar',
			'/stats',
			'/history',
			'/activity',
			'/notifications',
			'/import',
			'/integrations',
			'/settings',
			'/settings/profile',
			'/settings/tracking',
			`/u/${user.username}`
		]) {
			await page.goto(path);
			// What stops a vertical scroll: a `touch-action` without it, between the element and the
			// page. Kept on purpose: the grip that moves a work in a ranked list
			const stuck = await page.evaluate(() => {
				const free = (el: Element) => {
					const action = getComputedStyle(el).touchAction;
					return /auto|manipulation|pan-y/.test(action);
				};
				return [...document.querySelectorAll('main *, header *, nav *')]
					.filter((el) => el.getClientRects().length && !el.closest('dialog, svg'))
					.filter((el) => {
						for (let at: Element | null = el; at; at = at.parentElement) if (!free(at)) return true;
						return false;
					})
					.map((el) => el.outerHTML.slice(0, 120));
			});
			expect(stuck, path).toEqual([]);
		}
	});
});
