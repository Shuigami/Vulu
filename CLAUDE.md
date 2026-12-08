# Vulu

Web app to track movies, TV shows, anime, manga and books in a single library: search a title, add it, track progress (episodes, chapters, pages), rate it, see upcoming releases. Metadata comes from TMDB (movies/TV), AniList (anime/manga) and Open Library (books).

**Read `docs/` first.** `docs/v1-spec.md` (stack, architecture, V1 scope, development order) and `docs/schema.sql` (validated PostgreSQL schema) are the source of truth. Both are in French. Do not change the stack without asking.

## Stack

SvelteKit 3 + TypeScript (strict, adapter-node), PostgreSQL 16, Drizzle ORM (node-postgres driver), Better Auth, pg-boss (no Redis), Tailwind CSS 4, search with pg_trgm + unaccent, Vitest. Package manager: pnpm. Node >= 24.

## Commands

| Command            | What it does                                                       |
| ------------------ | ------------------------------------------------------------------ |
| `pnpm db:up`       | Start PostgreSQL 16 in Docker (`docker-compose.dev.yml`)           |
| `pnpm db:migrate`  | Apply migrations in `drizzle/`                                     |
| `pnpm db:generate` | Generate a migration from changes in `src/lib/server/db/schema.ts` |
| `pnpm dev`         | SvelteKit dev server                                               |
| `pnpm worker:dev`  | Worker (pg-boss) in watch mode                                     |
| `pnpm lint`        | Prettier check + ESLint                                            |
| `pnpm check`       | svelte-check (types)                                               |
| `pnpm test`        | Vitest, once. Needs a migrated database (`db:up` + `db:migrate`)   |
| `pnpm format`      | Prettier write                                                     |
| `pnpm test:e2e`    | Playwright on the built app (`e2e/`), no worker. Migrated database |

Before finishing a task: `pnpm lint && pnpm check && pnpm test` must pass.

## Layout

```
docs/                    spec and reference schema (source of truth, French)
drizzle/                 SQL migrations (0000 and 0002 are hand-written), meta/ is generated
src/env.ts               app environment variables, validated at startup ($app/env/private)
src/hooks.server.ts      session -> locals.user / locals.session, serves /api/auth/*
src/lib/server/db/       schema.ts (Drizzle), index.ts (createDb)
src/lib/server/auth/     createAuth (Better Auth on the users table, usernames)
src/lib/server/app.ts    app-only singletons: db, auth (reads $app/env/private)
src/lib/server/providers/ TMDB, AniList, Open Library clients (rate limiter, retries in http.ts, cache.ts)
src/lib/server/catalogue.ts provider per media type, cached search, import/upsert into the catalogue
src/lib/server/jobs.ts   pg-boss queue names, payload types, requestJob (send and wait for the output)
src/lib/server/          other server-only code shared by the app and the worker
src/lib/auth-client.ts   Better Auth browser client; auth-errors.ts maps error codes to messages
src/lib/i18n/            en.ts (reference) and fr.ts dictionaries, messages(locale); page.svelte.ts for components
src/routes/locale/       language picker endpoint (cookie, users.locale), LocalePicker.svelte
src/lib/server/library.ts library entries: add, update (applyChange rules + activity_events), list
src/lib/server/search.ts local fuzzy search, then providers through the worker
src/lib/server/calendar.ts upcoming episodes, Paris-time formatting (server-side)
src/lib/server/episodes.ts TV seasons and episodes on the media page, mark an episode or a season seen
src/lib/server/social.ts follows, profiles, activity feed, community ratings (visibility rule)
src/lib/server/stats.ts  stats page (#103): filters (types, period), heatmap, month calendar, charts, streaks
src/lib/server/export.ts full JSON/CSV export (/settings/export.json|csv)
src/lib/server/lists.ts  custom lists: CRUD, owner checks, visibility (public list + non-private profile)
src/lib/server/profile.ts display name, avatars (bytes in `avatars`, served by src/routes/avatars/[id])
src/lib/server/mail.ts   SMTP via nodemailer (SMTP_URL, MAIL_FROM); without SMTP_URL, prints to console
src/lib/server/notifications.ts release notifications: today's episodes by e-mail and web push (daily job)
src/lib/server/webpush.ts web push without a library: VAPID (RFC 8292), aes128gcm encryption (RFC 8291)
src/lib/server/discover.ts home page: provider trending and recommendations, popular on Vulu
src/lib/server/imports/  library imports: Goodreads, MAL, Letterboxd parsers, runImport (match, add, journal)
src/lib/server/jellyfin.ts webhook payload parsing and the template to paste in Jellyfin
src/lib/server/scrobble.ts watched events -> library progress (worker side)
src/lib/server/franchises.ts anime franchises: merge works stored per AniList season (entries, journal, lists, views)
src/routes/hooks/        webhooks, no session: /hooks/jellyfin/[token]
src/lib/labels.ts        media types and statuses, score scale conversions (shared client/server)
src/routes/(app)/        pages; browsing is public, personal pages and actions call requireUser (server/guard.ts): / (Accueil, +1),
                         /search, /media/[id], /library, /lists, /lists/[id], /calendar,
                         /stats, /import, /integrations, /activity, /u/[username], /settings
static/                  PWA manifest and icons (PNGs drawn from static/icons/icon.svg)
src/routes/(auth)/       /login, /signup, /forgot-password, /reset-password
src/worker/index.ts      worker entry point (pg-boss); only the worker calls external APIs
e2e/                     Playwright tests of the critical flows (fixtures.ts seeds through the server code)
.github/workflows/ci.yml lint, types, migrations on an empty database, schema drift check, tests
.github/workflows/release.yml image to ghcr.io/shuigami/vulu on every v* tag
.github/workflows/dev.yml image :dev, deployed to dev.vulu.shuii.net (deploy/dev/)
Dockerfile, docker-compose.yml, Caddyfile  production: caddy, app, worker, postgres, one-shot migrate
src/lib/server/db/migrate.ts migrations without drizzle-kit (production)
scripts/backup.sh        nightly pg_dump into restic (host cron)
```

## Production

- One image runs the app (`node build`), the worker and `migrate.ts` (`node --import tsx …`, so `tsx` is a runtime dependency). The build validates `src/env.ts`, hence the placeholder values in the Dockerfile; real values are read at runtime.
- The compose project is `vulu-prod`, not `vulu`, which is the dev database's project.
- The app sets `ORIGIN`, `BETTER_AUTH_URL` and `DATABASE_URL` from `VULU_DOMAIN` and `POSTGRES_PASSWORD`. `BODY_SIZE_LIMIT` must stay above the 5 MB import cap.
- Deployed at https://vulu.shuii.net on a netcup VPS (Debian 13, 4 GB) shared with other projects: SSH as `shui` (key only), stack in `/srv/vulu`, shared Caddy in `/srv/proxy` (`deploy/proxy/`, the bundled caddy is disabled by `docker-compose.override.yml`). Release: push a `v*` tag, then `docker compose pull && docker compose up -d` in `/srv/vulu`.
- netcup blocks outbound 25/465/587: mail goes through Brevo on port 2525. Nightly restic backup to Cloudflare R2 (shui's crontab, 03:30 UTC, log in `/srv/vulu/backup.log`).
- `/_app/version.json` holds the commit the image was built from (`VULU_VERSION` build-arg -> `version.name` in `vite.config.ts`).

## Dev environment

https://dev.vulu.shuii.net runs one branch at a time to try it before merging (stack in `/srv/vulu-dev`, `deploy/dev/`): image `ghcr.io/shuigami/vulu:dev`, database `vulu_dev` in the production postgres, 400 MB per container, password sign-in only (no Google/GitHub OAuth). The site is behind basic auth, except `/_app/version.json`, `/manifest.webmanifest`, `/icons/*` and `/service-worker.js`.

- Deploy a branch (works from a cloud session, no SSH needed): `git push -f origin HEAD:dev`, or `gh workflow run dev.yml -f ref=<branch>` (the branch must contain the `VULU_VERSION` change in `vite.config.ts`, i.e. be based on a main that has it). Then `gh run watch` on the run: its Deploy step pulls the image over SSH, restarts the stack, and fails with `docker compose ps` and the last logs if migrations fail or the app does not serve the commit.
- Check what runs: `curl -s https://dev.vulu.shuii.net/_app/version.json` -> `{"version":"<sha>"}`.
- The deploy key in GitHub secrets (`DEV_DEPLOY_SSH_KEY`, `DEV_DEPLOY_KNOWN_HOSTS`) can only run `/srv/vulu-dev/deploy.sh` (forced command in shui's `authorized_keys`). Migrations of a branch apply to `vulu_dev` and are not rolled back: if a later branch fails on them, drop and recreate `vulu_dev` on the server.

## Conventions

- Code, identifiers, comments and commit messages in English.
- Interface languages (#99): English (default) and French. Every user-facing string lives in `src/lib/i18n/en.ts` (the reference) and `fr.ts` (typed `Messages`, so a missing key fails `pnpm check`); messages with parameters or plurals are functions. Components read `i18n.m` (`src/lib/i18n/page.svelte.ts`, from `page.data.locale` set by the root `+layout.server.ts`); server and worker code calls the pure `messages(locale)` with `locals.locale` (hooks: account `users.locale`, else the `locale` cookie, else English) or the recipient's `users.locale` (e-mails, push). The picker posts to `/locale` (cookie, and the account when signed in; works without JavaScript); sign-up stores the cookie's language. Shared code that formats text takes the locale as a parameter; parsers throw error codes (`ImportError`) that pages translate. Accounts created before #99 kept French. Provider metadata stays as stored (TMDB is queried in French).
- Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`), small and focused commits. Work on a branch, never directly on `main`.
- Never commit secrets or API keys. `.env` is git-ignored; document new variables in `.env.example`.
- Shared server code must not import `$app/*` or other SvelteKit-only modules, and uses relative imports, so the worker (run with tsx) can load it. Pass config (e.g. the database URL) in as arguments. Only `src/lib/server/app.ts` and SvelteKit files read `$app/env/private`.
- SvelteKit 3: environment variables are declared in `src/env.ts`; `resolve()` from `$app/paths` takes paths without a leading slash (`resolve('login')`); links that keep the scroll use `data-sveltekit-reset="false"` (`noscroll`/`keepfocus` are gone).
- Auth: Better Auth uses the `users` table (`name` -> `display_name`, `image` -> `avatar_url`) and `sessions`, `accounts`, `verifications`. Sign-up is open (password, Google or GitHub; the `invites` table is unused). Signing in with Google (or GitHub with a verified e-mail) on an existing password account links it and drops the password and sessions (local e-mails are unverified: `accountLinking` + account hook); the username is chosen at password sign-up and derived from the e-mail for OAuth. Only password reset sends e-mails (one-hour link, other sessions revoked); no e-mail verification yet. Browsing needs no account: public loads use `viewerId(locals)` (signed-out = `ANONYMOUS_ID`, sees only public data), personal pages and every action call `requireUser(locals, url)`, which redirects to `/login?redirectTo=`.
- Database changes: edit `schema.ts`, run `pnpm db:generate`, commit the generated migration. Things drizzle-kit cannot express (extensions, functions, triggers) go in a custom migration: `pnpm drizzle-kit generate --custom --name <name>`. Keep `docs/schema.sql` in sync when the schema changes.
- Drizzle uses `casing: 'snake_case'`: camelCase in TypeScript, snake_case in SQL.
- Fuzzy search compares `f_unaccent(lower(title))` so queries hit `media_titles_trgm_idx`.
- Providers: only the worker calls them. The app gets provider results with `requestJob(boss, QUEUES.search, …)`. Responses are cached in `provider_cache` (1 day, purged daily). Clients take `fetch` and `limiter` options so tests use fake responses, never the network. Imports match on the primary external id (`upsertMedia`); the source of truth per type is TMDB (movie, tv), AniList (anime, manga), Open Library (book).
- Library changes go through `updateEntry`, which applies the automatic rules (`applyChange`: progress caps, status follows progress, dates) and writes `activity_events` in the same transaction. Never update `library_entries` directly.
- Home "Reprendre" cards: a long press (`use:longpress` in `src/lib/longpress.ts`: touch, right click, context menu key; cancelled by movement or scroll, swallows the following click), or the "⋯" button, opens `EntryMenu.svelte` (a veil with the card cut out, the menu floating under it, above it when there is no room) to change the status through `?/status` (`changeStatus`, `updateEntry` rules). "Terminé" asks first when it fills the progress.
- Page reached (#138): on a home "Reprendre" card without seasons, a long press on `+1` (right click, context menu key; `longpress` with `ignore: ''`) or a tap on the figure opens `ProgressSheet.svelte`: type the page / chapter / episode reached, or a percentage of the edition's count, `+10/+25/+50` (`+1/+5/+10` for other types), or "Terminé" (asks first like the entry menu). It posts `?/progress` (`setProgress` -> `changeEntry`: one event for the jump). On the media page the progress bar is a slider (`.progress-slider` in `layout.css`), saved on release.
- Rating when finished (#123): a change that completes a work (`changeEntry(...).completed`: +1, the page sheet, the status menu, the library grid) calls `askRating` (`rating.svelte.ts`) when the entry has no score: a discreet notice at the bottom with the toasts (`RatePrompt.svelte` in `Toaster.svelte`, blocks nothing, leaves when its 8 s countdown bar runs out, paused under the mouse), whose tap or "Rate it" opens `RateSheet.svelte` (app layout), which posts half stars and an optional review to `/media/[id]?/rate`. On the media page and in the quick add (stars at hand) it is `later`: kept in sessionStorage and asked after the next navigation (`askPendingRating` in the app layout), dropped if the work gets rated or removed meanwhile (`forgetRating`). Episodes too: a +1 (home, library) or an episode marked on the media page returns `episodeToRate` (`episodes.ts`: the episode reached, null when rated already or when the work is finished, which is rated instead) and the notice reads "Episode seen"; its sheet has stars only and posts `halves` to `/media/[id]/episodes/[episodeId]?/rate`. Marked on the episode page (stars at hand) it is `later`. `forgetRating(mediaId, episodeId | null | 'all')`. Imports and scrobbles never ask.
- Toasts are for failures only (`toastError`): a success shows no text, the page changes and phones feel `done()` (success haptic); undoing is done from the interface. They sit right above the tab bar and the bars fixed over it on phones: those bars carry `use:bottombar` (`src/lib/bottombar.ts`), which shares their height as `--bar-h`.
- Bottom sheets (`ProgressSheet`, `RateSheet`, `CompletionDate`): `<dialog>` from the bottom on phones, padded by `env(safe-area-inset-bottom)`, closed by dragging down and lifted above the on-screen keyboard (VisualViewport: the bottom padding grows by the keyboard height, measured again for a while after each change since iOS settles late; a shadow in the sheet's colour runs below it, so the space under the keypad is never the page; the page under an open sheet is locked, or iOS scrolls it past the layout viewport when the keyboard comes back) by `use:sheetdrag` in `src/lib/sheet.ts`. Buttons get a `position: relative` on iOS (haptic switch, `haptics.ts`): no `::after` overlay tricks on them. A field that must bring up the keyboard is focused synchronously in the opening tap (`flushSync`), or on `touchend` after a long press (iOS).
- Swipe between works (#97): tapping a card of a row (library, home shelves, lists, search) calls `startBrowse` (`browse.svelte.ts`, kept in sessionStorage, survives a reload); the media page swipes along it (`use:swipe` in `swipe.ts`: touch only, `touch-action: pan-y`, ignores sideways scrollers, fields, `data-no-swipe`, screen edges); the neighbours sit right beside the page as placeholders (`MediaSkeleton` with `work`, filled from `preloadData`), the row slides until the neighbour is in place and the real page replaces it there (`step(..., swiped)`: no skeleton, `sliding` in the layout), with ← / → and margin arrows on wide screens (`BrowseNav.svelte`). Moving replaces the history entry (Back returns to the row); provider results are imported on the way (`search?/open`). The row is dropped on leaving media pages or on a direct open (`followNavigation` in the app layout).
- Spoiler protection (#125): `users.spoilers` (`off`, `blur` by default, `titles`; in the session like `ratingScale`, `spoilers` in the app layout data, `off` signed out), set in `/settings`. Only for works in the viewer's library: unseen episodes' stills (lists, up next, neighbours) and the episode page's still and synopsis are wrapped in `Spoiler.svelte` (blurred; "tap to reveal" on the episode page only); with `titles`, their titles read "Episode N".
- New episodes (#124): `withSeasons` also returns `aired` (`airedUpTo`: the last absolute episode out, one grouped query); cards show `aired - progress` as "3 new" (`NewEpisodes.svelte`, home "Reprendre" and in-progress library cards), and "Reprendre" puts ready-to-watch works first, most recent after that.
- Not interested any more (#140): `library_entries.not_interested` (`setNotInterested`, through `updateEntry`, logs nothing), on TV and anime from the media page's tracking card and the "Reprendre" menu. A muted entry keeps its status, progress and score but leaves the calendar, the home week, release notifications, "Reprendre" and `airing-refresh` (unless someone else still follows the work); the library marks it and filters it (`?muted`). Imports and scrobbles leave the flag alone.
- Rewatch / reread (`{ rewatch: true }`, completed entries only): `repeat_count` + 1; a movie logs one more `completed` (with its runtime), other types start over at 0 (`started`, dates reset to the new run). Stats then count the rewatch through the usual events. Editing the count by hand logs nothing.
- Search: local results first; providers are queried (all types in parallel) only below `LOCAL_ENOUGH` results, and streamed to the page. Adult media are hidden. TMDB drops Japanese animation, series and films (AniList owns anime), except for imports (`keepAnime`), which look them up on AniList (`findAnime`: Trakt anime spread over AniList seasons, Letterboxd anime films); the local search also hides TMDB anime imported before that.
- Anime franchises (docs/franchises-anime.md, #52): AniList `get` of a series (TV, TV_SHORT, ONA) walks `PREQUEL` to the first season, then `SEQUEL` (earliest series one), and returns one work with `seasons` (one per AniList entry, `seasons.anilist_id`); every season's AniList/MAL id is a secondary id of it. `syncEpisodes` builds each season's episodes from AniList counts, TMDB (each season lined up on its start date in the shared TMDB show) and the AniList schedule (`schedules`, one request). Works stored per season (before franchises, or created by list imports) are merged into their franchise by `mergeSeasons` after each franchise episode sync, and by the `anime-franchises` job (queued at every worker start: re-imports each anime series not yet a franchise). Merged entries follow `mergeEntries` (progress up to the last season started, latest season's score, other scores in the notes) and are written directly, logging nothing. Imports resolve an AniList series season to its franchise (`animeWork` in `imports/run.ts`, AniList fetched only for an unknown franchise) and merge a user's rows of one franchise into one entry with `mergeEntries`, placed by AniList's episode counts (Trakt's spread over AniList seasons recomposes into the absolute progress). Search hides provider results of known seasons (secondary ids) and opening an AniList season lands on its franchise tab (`?saison=`); trending and recommendations show a franchise once. Jellyfin: a series named like season 2+ of a franchise is that season, otherwise the Jellyfin season is the franchise season (TVDB numbering of split cours can differ: known limit).
- Episode tracking (TV, and anime matched on TMDB, whose episodes form one group without season, id 0 in `seasonList`/`markSeason`; unmatched anime keep the progress grid): progress stays the single counter; marking an episode means "seen up to here" (progress = its absolute number, never moved back by marking, `episode_id` on the event), unmarking goes back to the episode before. `episode_views` only add dates (current run: since `started_on`) and track specials (season 0, no absolute number, no progress).
- Episodes: after a TV/anime import the worker queues `media-episodes` (TMDB: all seasons; AniList: upcoming schedule, future episodes that leave it are deleted). Anime series also get every episode from TMDB (title, synopsis, still): matched by title (sequel markers dropped) among TMDB anime, then the run starts at the TMDB episode aired on the AniList start date, numbered across TMDB seasons (split cours); AniList keeps the exact times of scheduled episodes. The match is kept in `media.extra.tmdbId` (fix a wrong one there; not an external id, one TMDB show spans several AniList entries; `upsertMedia` merges `extra`). No match: schedule only. `airing-refresh` (daily 03:00 UTC) re-imports airing media followed by someone, bypassing the cache. TMDB air dates are stored at 00:00 UTC and shown without a time.
- Imports (`library-import` job): AniList by public username (the worker fetches the lists, media come embedded, no per-title call); Goodreads CSV parsed in the app, books matched on Open Library by ISBN then title/author (1 request per book); MyAnimeList XML (.xml or .xml.gz, parsed in the app, capped at 50 MB decompressed) matched through AniList by MAL id, 50 per request; Letterboxd export (ZIP or its CSV files, parsed in the app, own small ZIP reader) matched on TMDB by title and year (±1); Trakt by public username (`TRAKT_CLIENT_ID`), or for private profiles by OAuth sign-in (PKCE, no secret; redirect URI `<origin>/import/trakt`, state and verifier in a cookie; the worker trades the code for a token, imports `/users/me`, then revokes it, nothing stored), TMDB ids imported from TMDB. A finished work whose every unit was seen is imported as completed. Existing library entries are never changed; journal events use dedup keys `import:<source>:<mediaId>:<kind>` so a replay adds nothing. Unmatched rows are stored in `import_jobs.unmatched`. One running import per user.
- Jellyfin: plugin "Webhook", Generic destination, with the template from `jellyfin.ts` (every value a quoted string). The endpoint checks the token, keeps finished plays (`PlayedToCompletion`, or 90 % of runtime) and "marked as played", queues `jellyfin-event` and answers 202. Episodes carry no series provider id: the worker matches `SeriesName` in the user's library, then the catalogue (similarity ≥ 0.9), then providers (exact title). Progress only moves forward; `updateEntry(..., { source, dedupKey })` makes deliveries idempotent per item and day. The last 20 events are kept in `integrations.settings.recent`.
- Social: follows need no approval. Profiles are public by default; a `private` profile and entries with `is_private` are only visible to their owner (`visibleTo` in `social.ts`, use it in every query that shows someone else's data). Feeds show `started`, `completed` and `rated` events, never `source = 'import'`. Feed events take one emoji reaction per member (`REACTIONS` in `labels.ts`) and comments (`COMMENT_MAX`), on events the member can see (`react`, `addComment`; a comment is deleted by its author or the event's owner); the feeds post to `/activity/[id]` (the event's page) with `update({ navigate: false })` to stay in place (#80). Public lists can be liked (`likeList`, not one's own); the home page shows the most liked (`popularLists`, #83).
- Release notifications (#37): `release-notifications` runs daily at 08:00 Europe/Paris and sends each user the episodes airing today (Paris day) of their followed works (`FOLLOWED` in `calendar.ts`): an e-mail if `notification_settings.release_email`, a push to every row of `push_subscriptions`. `last_release_day` makes a replay send nothing. Devices subscribe from `/settings` (service worker `push` / `notificationclick`, endpoint `settings/push`); a 404/410 from the push service deletes the device. Push needs `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` (`pnpm vapid:keys`, generate once); without them only e-mails go out. iOS only offers push to the app added to the home screen (16.4+).
- Shared links (#82, #93): every `card.png` route (profile, list, compatibility, media with `?par=`, recap) takes `?format=story` for 1080x1920 (`cards/stories.ts`); `StoryButton.svelte` hands the image to the share sheet where the device shares files, downloads it otherwise. Signed-out visitors of a profile, list or someone's comparison get `SignUpPrompt.svelte`; sign-up honours `?redirectTo=` like sign-in. Lists can be copied (`copyList`: a private copy, same order).
- Ranked lists and the widget (#78, #79): a list with `is_ranked` numbers its works in list order (shown only when sorted by position with every type), the owner moves a work one rank with `moveInList`, and its card and story read "Top N" with numbered posters (the story takes up to 12). `/u/<username>/now.png` (`nowCard`, 1200x352, `nowInProgress`) shows a public profile's latest in-progress works as signed out (`?lang=` since embeds send no cookie, cached 15 min); `/settings` gives its URL and Markdown.
- Home page discovery: trending and recommendations go through the `provider-discover` job (cached 1 day) and are streamed; provider suggestions not yet in the catalogue are opened with `search?/open` (import without adding).
- Dates are formatted on the server in `Europe/Paris` and the page's language (`dateFormat` in `calendar.ts`), so pages do not depend on the browser timezone.
- Scores are stored out of 100; progress is generic (`progress` = episodes/chapters/pages, `progress_secondary` = seasons/volumes).
- Images are hot-linked from provider CDNs, never re-hosted. Only avatars are stored: cropped to 256 px in the browser, at most 300 KB, type checked from the bytes, kept in the `avatars` table (backed up by pg_dump).
- RAM matters (shared small VPS): avoid adding services or heavy dependencies without asking.
