// Drizzle translation of docs/schema.sql (source of truth).
// Extensions, f_unaccent() and updated_at triggers live in custom SQL migrations (see drizzle/).
// Column names are camelCase here and snake_case in the database (casing: 'snake_case').
import type { SocialKind } from '../../social-kinds';
import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	customType,
	date,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	smallint,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import type { ChapterMark } from '../../book-progress';
import type { BookEdition, Chapter, Credits } from '../providers/types';

const citext = customType<{ data: string }>({ dataType: () => 'citext' });
const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const mediaRef = () =>
	bigint({ mode: 'number' })
		.notNull()
		.references(() => media.id, { onDelete: 'cascade' });
const userRef = () =>
	uuid()
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' });
const timestamptz = () => timestamp({ withTimezone: true });
const createdAt = () => timestamptz().notNull().defaultNow();
const updatedAt = () => timestamptz().notNull().defaultNow();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export const mediaType = pgEnum('media_type', ['movie', 'tv', 'anime', 'manga', 'book']);
export const releaseStatus = pgEnum('release_status', [
	'announced',
	'releasing',
	'finished',
	'cancelled',
	'hiatus'
]);
export const provider = pgEnum('provider', [
	'tmdb',
	'imdb',
	'tvdb',
	'anilist',
	'mal',
	'mangaupdates',
	'openlibrary',
	'isbn13',
	'google_books',
	'hardcover'
]);
export const entryStatus = pgEnum('entry_status', [
	'planned',
	'in_progress',
	'completed',
	'paused',
	'dropped'
]);
export const eventKind = pgEnum('event_kind', [
	'episode',
	'chapter',
	'volume',
	'pages',
	'started',
	'completed',
	'rated',
	'status_changed'
]);
export const eventSource = pgEnum('event_source', ['manual', 'jellyfin', 'plex', 'import', 'api']);
// How precisely a completion is dated (#102): exact day, month, year, or not remembered
export const datePrecision = pgEnum('date_precision', ['day', 'month', 'year', 'unknown']);
export const visibility = pgEnum('visibility', ['private', 'unlisted', 'public']);
export const jobStatus = pgEnum('job_status', ['pending', 'running', 'done', 'failed']);

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
export const users = pgTable(
	'users',
	{
		id: uuid().primaryKey().defaultRandom(),
		email: citext().notNull().unique('users_email_key'),
		username: citext().notNull().unique('users_username_key'),
		emailVerified: boolean().notNull().default(false),
		displayName: text(), // Better Auth "name"
		avatarUrl: text(), // Better Auth "image"
		locale: text().notNull().default('en'),
		ratingScale: smallint().notNull().default(5),
		// Spoiler protection (#125): unseen episodes' stills and synopses blurred, titles too
		spoilers: text().notNull().default('blur'),
		// Books tracked by page or by chapter (#167): the unit new book entries get
		bookUnit: text().notNull().default('pages'),
		profileVisibility: visibility().notNull().default('public'),
		// Favorites in the order chosen on the profile (media ids); others come first, newest first
		favoriteOrder: bigint({ mode: 'number' })
			.array()
			.notNull()
			.default(sql`'{}'`),
		// Library filters saved under a name, shown first on the library page (library-views.ts)
		// Secret of the iCalendar feed's address (ical.ts); null: no feed
		calendarToken: text().unique('users_calendar_token_key'),
		// The bell (social-notifications.ts): what others did after this is new
		socialSeenAt: timestamptz().notNull().defaultNow(),
		libraryViews: jsonb().$type<{ name: string; query: string }[]>().notNull().default([]),
		plan: text().notNull().default('free'),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		check('users_username_check', sql`${t.username} ~ '^[a-zA-Z0-9_]{3,30}$'`),
		check('users_rating_scale_check', sql`${t.ratingScale} IN (5, 10, 100)`),
		check('users_spoilers_check', sql`${t.spoilers} IN ('off', 'blur', 'titles')`),
		check('users_book_unit_check', sql`${t.bookUnit} IN ('pages', 'chapters')`),
		check('users_locale_check', sql`${t.locale} IN ('en', 'fr')`)
	]
);

// Uploaded avatars (resized to 256 px by the browser), served at /avatars/<user id>.
// Kept in the database so the nightly pg_dump backs them up.
export const avatars = pgTable('avatars', {
	userId: userRef().primaryKey(),
	contentType: text().notNull(),
	data: bytea().notNull(),
	updatedAt: updatedAt()
});

// ---------------------------------------------------------------------------
// Authentication (tables used by Better Auth, see src/lib/server/auth)
// ---------------------------------------------------------------------------
export const sessions = pgTable(
	'sessions',
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: userRef(),
		token: text().notNull().unique('sessions_token_key'),
		expiresAt: timestamptz().notNull(),
		ipAddress: text(),
		userAgent: text(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [index('sessions_user_idx').on(t.userId)]
);

// One row per sign-in method: provider_id 'credential' holds the password hash.
export const accounts = pgTable(
	'accounts',
	{
		id: uuid().primaryKey().defaultRandom(),
		userId: userRef(),
		providerId: text().notNull(),
		accountId: text().notNull(),
		accessToken: text(),
		refreshToken: text(),
		idToken: text(),
		accessTokenExpiresAt: timestamptz(),
		refreshTokenExpiresAt: timestamptz(),
		scope: text(),
		password: text(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		unique('accounts_provider_id_account_id_key').on(t.providerId, t.accountId),
		index('accounts_user_idx').on(t.userId)
	]
);

export const verifications = pgTable(
	'verifications',
	{
		id: uuid().primaryKey().defaultRandom(),
		identifier: text().notNull(),
		value: text().notNull(),
		expiresAt: timestamptz().notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [index('verifications_identifier_idx').on(t.identifier)]
);

// Beta invitations. Unused since sign-up is open; kept for the existing rows.
export const invites = pgTable('invites', {
	email: citext().primaryKey(),
	invitedBy: uuid().references(() => users.id, { onDelete: 'set null' }),
	createdAt: createdAt(),
	usedAt: timestamptz()
});

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------
export const media = pgTable(
	'media',
	{
		id: id(),
		type: mediaType().notNull(),
		title: text().notNull(),
		originalTitle: text(),
		overview: text(),
		status: releaseStatus(),
		startDate: date(),
		endDate: date(),
		posterUrl: text(),
		backdropUrl: text(),
		runtimeMinutes: integer(),
		totalUnits: integer(),
		totalUnitsSecondary: integer(),
		isAdult: boolean().notNull().default(false),
		extra: jsonb().$type<Record<string, unknown>>().notNull().default({}),
		lastSyncedAt: timestamptz(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		check('media_total_units_check', sql`${t.totalUnits} >= 0`),
		check('media_total_units_secondary_check', sql`${t.totalUnitsSecondary} >= 0`),
		index('media_type_idx').on(t.type),
		index('media_sync_queue_idx')
			.on(t.lastSyncedAt)
			.where(sql`${t.status} IN ('releasing', 'announced')`)
	]
);

export const mediaExternalIds = pgTable(
	'media_external_ids',
	{
		mediaId: mediaRef(),
		provider: provider().notNull(),
		externalId: text().notNull(),
		isPrimary: boolean().notNull().default(false)
	},
	(t) => [
		primaryKey({ name: 'media_external_ids_pkey', columns: [t.provider, t.externalId] }),
		index('media_external_ids_media_idx').on(t.mediaId),
		uniqueIndex('media_one_primary_source')
			.on(t.mediaId)
			.where(sql`${t.isPrimary}`)
	]
);

// Works merged into another (duplicate records of a book): their old links lead to it
export const mediaRedirects = pgTable(
	'media_redirects',
	{
		fromId: bigint({ mode: 'number' }).primaryKey(),
		mediaId: mediaRef()
	},
	(t) => [index('media_redirects_media_idx').on(t.mediaId)]
);

export const mediaTitles = pgTable(
	'media_titles',
	{
		id: id(),
		mediaId: mediaRef(),
		title: text().notNull(),
		locale: text()
	},
	(t) => [
		unique('media_titles_media_id_title_key').on(t.mediaId, t.title),
		index('media_titles_trgm_idx').using('gin', sql`f_unaccent(lower(${t.title})) gin_trgm_ops`)
	]
);

export const genres = pgTable('genres', {
	id: integer().primaryKey().generatedAlwaysAsIdentity(),
	slug: text().notNull().unique('genres_slug_key'),
	name: text().notNull()
});

export const mediaGenres = pgTable(
	'media_genres',
	{
		mediaId: mediaRef(),
		genreId: integer()
			.notNull()
			.references(() => genres.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ name: 'media_genres_pkey', columns: [t.mediaId, t.genreId] })]
);

export const seasons = pgTable(
	'seasons',
	{
		id: id(),
		mediaId: mediaRef(),
		number: integer().notNull(), // 0 = specials
		title: text(),
		airDate: date(),
		episodeCount: integer(),
		posterUrl: text(),
		// Anime franchises: each season is an AniList entry (docs/franchises-anime.md)
		anilistId: text(),
		status: releaseStatus()
	},
	(t) => [unique('seasons_media_id_number_key').on(t.mediaId, t.number)]
);

export const episodes = pgTable(
	'episodes',
	{
		id: id(),
		mediaId: mediaRef(),
		seasonId: bigint({ mode: 'number' }).references(() => seasons.id, { onDelete: 'cascade' }),
		number: integer().notNull(),
		absoluteNumber: integer(),
		title: text(),
		airDate: timestamptz(),
		runtimeMinutes: integer(),
		overview: text(),
		stillUrl: text(), // hot-linked from the provider CDN
		// TMDB: the episode's directors, writers and guest stars, then its regulars (#160)
		credits: jsonb().$type<Credits>()
	},
	(t) => [
		unique('episodes_season_id_number_key').on(t.seasonId, t.number),
		// Anime episodes have no season: keep them unique per media too (NULLs never collide in UNIQUE)
		uniqueIndex('episodes_media_id_number_no_season_key')
			.on(t.mediaId, t.number)
			.where(sql`${t.seasonId} IS NULL`),
		index('episodes_media_idx').on(t.mediaId, t.absoluteNumber),
		index('episodes_calendar_idx').on(t.airDate)
	]
);

// ---------------------------------------------------------------------------
// User library
// ---------------------------------------------------------------------------
export const libraryEntries = pgTable(
	'library_entries',
	{
		id: id(),
		userId: userRef(),
		mediaId: bigint({ mode: 'number' })
			.notNull()
			.references(() => media.id, { onDelete: 'restrict' }),
		status: entryStatus().notNull().default('planned'),
		score: smallint(), // out of 100, displayed in users.rating_scale
		progress: integer().notNull().default(0), // episodes / chapters / pages
		progressSecondary: integer().notNull().default(0), // seasons / volumes; books: the other unit's marker
		repeatCount: integer().notNull().default(0),
		// The reader's total, in the entry's unit: their edition's page count when it differs from
		// the catalogue's (#85), the chapter count of a book tracked by chapter (#167)
		totalUnitsOverride: integer(),
		// Books (#167): 'chapters', or 'pages' (null: pages, entries from before). Frozen at add time
		bookUnit: text(),
		// Books (#168): the edition read (Open Library), for its cover, title and page count
		edition: jsonb().$type<BookEdition>(),
		// Books: the chapters of the reader's own EPUB, before the work's (`media.extra.toc`)
		toc: jsonb().$type<Chapter[]>(),
		// Books: the pages where the reader said a chapter ends, when no table of contents places them
		chapterMarks: jsonb().$type<ChapterMark[]>(),
		// Books: the reader's own photo of their copy (`entry_covers`), /covers/<id>?v=<version>;
		// shown before the edition's cover and the work's
		coverUrl: text(),
		startedOn: date(),
		completedOn: date(), // first day of the month / year for those precisions, null when unknown
		completedPrecision: datePrecision().notNull().default('day'),
		completedAtRelease: boolean().notNull().default(false), // "seen at release" (#102)
		review: text(),
		reviewSpoiler: boolean().notNull().default(false), // others see the review hidden until clicked
		notes: text(),
		isFavorite: boolean().notNull().default(false),
		isPrivate: boolean().notNull().default(false),
		// "Not interested any more" (#140): its releases leave the calendar, notifications, Reprendre
		notInterested: boolean().notNull().default(false),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		check('library_entries_score_check', sql`${t.score} BETWEEN 0 AND 100`),
		check('library_entries_progress_check', sql`${t.progress} >= 0`),
		check('library_entries_progress_secondary_check', sql`${t.progressSecondary} >= 0`),
		check('library_entries_total_units_override_check', sql`${t.totalUnitsOverride} >= 0`),
		check('library_entries_book_unit_check', sql`${t.bookUnit} IN ('pages', 'chapters')`),
		unique('library_entries_user_id_media_id_key').on(t.userId, t.mediaId),
		index('library_user_status_idx').on(t.userId, t.status, t.updatedAt.desc().nullsFirst()),
		index('library_media_idx').on(t.mediaId)
	]
);

/** Books: the photo a reader took of their copy (`library_entries.cover_url`), like `avatars`. */
export const entryCovers = pgTable('entry_covers', {
	entryId: bigint({ mode: 'number' })
		.primaryKey()
		.references(() => libraryEntries.id, { onDelete: 'cascade' }),
	contentType: text().notNull(),
	data: bytea().notNull(),
	updatedAt: updatedAt()
});

// "Not for me" on a suggestion (#176): left out of the home shelves, by provider id (most
// suggestions are not in the catalogue)
export const dismissedWorks = pgTable(
	'dismissed_works',
	{
		userId: userRef(),
		provider: provider().notNull(),
		externalId: text().notNull(),
		createdAt: timestamptz().notNull().defaultNow()
	},
	(t) => [
		primaryKey({ name: 'dismissed_works_pkey', columns: [t.userId, t.provider, t.externalId] })
	]
);

export const episodeViews = pgTable(
	'episode_views',
	{
		userId: userRef(),
		episodeId: bigint({ mode: 'number' })
			.notNull()
			.references(() => episodes.id, { onDelete: 'cascade' }),
		viewedAt: timestamptz().notNull().defaultNow()
	},
	(t) => [primaryKey({ name: 'episode_views_pkey', columns: [t.userId, t.episodeId, t.viewedAt] })]
);

// One score per user and episode, on top of the show's own score (no feed event)
export const episodeRatings = pgTable(
	'episode_ratings',
	{
		userId: userRef(),
		episodeId: bigint({ mode: 'number' })
			.notNull()
			.references(() => episodes.id, { onDelete: 'cascade' }),
		score: smallint().notNull(), // out of 100, displayed in users.rating_scale
		ratedAt: timestamptz().notNull().defaultNow()
	},
	(t) => [
		primaryKey({ name: 'episode_ratings_pkey', columns: [t.userId, t.episodeId] }),
		check('episode_ratings_score_check', sql`${t.score} BETWEEN 0 AND 100`),
		index('episode_ratings_episode_idx').on(t.episodeId)
	]
);

export const activityEvents = pgTable(
	'activity_events',
	{
		id: id(),
		userId: userRef(),
		mediaId: mediaRef(),
		episodeId: bigint({ mode: 'number' }).references(() => episodes.id, { onDelete: 'set null' }),
		kind: eventKind().notNull(),
		amount: integer(),
		// Progress events (#157): the counter reached, so the journal says which episode / page
		progressAfter: integer(),
		minutes: integer(),
		source: eventSource().notNull().default('manual'),
		occurredAt: timestamptz().notNull().defaultNow(),
		// Backdated completion (#102): null = the moment itself; 'unknown' keeps the logging moment
		// but stays out of monthly charts and feeds
		precision: datePrecision(),
		dedupKey: text() // dedups replayed webhooks and imports
	},
	(t) => [
		unique('activity_events_user_id_dedup_key_key').on(t.userId, t.dedupKey),
		index('activity_user_time_idx').on(t.userId, t.occurredAt.desc().nullsFirst())
	]
);

// ---------------------------------------------------------------------------
// Social
// ---------------------------------------------------------------------------
export const follows = pgTable(
	'follows',
	{
		followerId: userRef(),
		followeeId: userRef(),
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ name: 'follows_pkey', columns: [t.followerId, t.followeeId] }),
		check('follows_not_self', sql`${t.followerId} <> ${t.followeeId}`),
		index('follows_followee_idx').on(t.followeeId)
	]
);

// Likes on written reviews (a review is the library entry's `review`)
export const reviewLikes = pgTable(
	'review_likes',
	{
		userId: userRef(),
		entryId: bigint({ mode: 'number' })
			.notNull()
			.references(() => libraryEntries.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ name: 'review_likes_pkey', columns: [t.userId, t.entryId] }),
		index('review_likes_entry_idx').on(t.entryId)
	]
);

// ---------------------------------------------------------------------------
// Custom lists
// ---------------------------------------------------------------------------
export const lists = pgTable(
	'lists',
	{
		id: id(),
		userId: userRef(),
		name: text().notNull(),
		description: text(),
		visibility: visibility().notNull().default('private'),
		isRanked: boolean().notNull().default(false),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [index('lists_user_idx').on(t.userId)]
);

export const listItems = pgTable(
	'list_items',
	{
		listId: bigint({ mode: 'number' })
			.notNull()
			.references(() => lists.id, { onDelete: 'cascade' }),
		mediaId: mediaRef(),
		position: integer().notNull(),
		note: text(),
		addedAt: timestamptz().notNull().defaultNow()
	},
	(t) => [primaryKey({ name: 'list_items_pkey', columns: [t.listId, t.mediaId] })]
);

// Likes on lists (#83): someone else's list the user can see
export const listLikes = pgTable(
	'list_likes',
	{
		userId: userRef(),
		listId: bigint({ mode: 'number' })
			.notNull()
			.references(() => lists.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ name: 'list_likes_pkey', columns: [t.userId, t.listId] }),
		index('list_likes_list_idx').on(t.listId)
	]
);

// Reactions and comments on feed events (#80); one reaction per user and event
export const eventReactions = pgTable(
	'event_reactions',
	{
		userId: userRef(),
		eventId: bigint({ mode: 'number' })
			.notNull()
			.references(() => activityEvents.id, { onDelete: 'cascade' }),
		emoji: text().notNull(),
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ name: 'event_reactions_pkey', columns: [t.userId, t.eventId] }),
		index('event_reactions_event_idx').on(t.eventId)
	]
);

export const eventComments = pgTable(
	'event_comments',
	{
		id: id(),
		eventId: bigint({ mode: 'number' })
			.notNull()
			.references(() => activityEvents.id, { onDelete: 'cascade' }),
		userId: userRef(),
		body: text().notNull(),
		createdAt: createdAt()
	},
	(t) => [index('event_comments_event_idx').on(t.eventId, t.createdAt)]
);

// ---------------------------------------------------------------------------
// Integrations and imports
// ---------------------------------------------------------------------------
export const integrations = pgTable(
	'integrations',
	{
		id: id(),
		userId: userRef(),
		kind: text().notNull(),
		webhookToken: text().unique('integrations_webhook_token_key'),
		credentials: bytea(), // OAuth tokens, encrypted by the application
		settings: jsonb().$type<Record<string, unknown>>().notNull().default({}),
		enabled: boolean().notNull().default(true),
		lastSyncedAt: timestamptz(),
		createdAt: createdAt()
	},
	(t) => [
		check(
			'integrations_kind_check',
			sql`${t.kind} IN ('jellyfin', 'plex', 'anilist', 'mal', 'trakt')`
		),
		unique('integrations_user_id_kind_key').on(t.userId, t.kind)
	]
);

// Release notifications (episodes of followed media airing today, sent by the worker each morning).
// A row exists once the user touched the setting or got a notification.
export const notificationSettings = pgTable(
	'notification_settings',
	{
		userId: userRef().primaryKey(),
		releaseEmail: boolean().notNull().default(false),
		// Push: every release in the morning, or episodes whose time is known when they come out
		releaseTiming: text().$type<'morning' | 'release'>().notNull().default('morning'),
		lastReleaseDay: date(), // Paris day of the last release notification, so a day is sent once
		// Kinds of social notifications turned off (SOCIAL_KINDS)
		socialOff: text()
			.array()
			.$type<SocialKind[]>()
			.notNull()
			.default(sql`'{}'`),
		lastReleaseAt: timestamptz() // Up to when episodes were announced as they came out
	},
	(t) => [
		check('notification_settings_timing_check', sql`${t.releaseTiming} IN ('morning', 'release')`)
	]
);

// Yearly challenge (#81): a goal of completed works per media type and year
export const challenges = pgTable(
	'challenges',
	{
		userId: userRef(),
		year: smallint().notNull(),
		type: mediaType().notNull(),
		goal: integer().notNull(),
		updatedAt: updatedAt()
	},
	(t) => [
		primaryKey({ name: 'challenges_pkey', columns: [t.userId, t.year, t.type] }),
		check('challenges_goal_check', sql`${t.goal} BETWEEN 1 AND 10000`)
	]
);

// Web push subscriptions, one per browser or installed app (PushSubscription from the browser).
export const pushSubscriptions = pgTable(
	'push_subscriptions',
	{
		id: id(),
		userId: userRef(),
		endpoint: text().notNull().unique('push_subscriptions_endpoint_key'),
		p256dh: text().notNull(), // browser public key, base64url
		auth: text().notNull(), // auth secret, base64url
		createdAt: createdAt()
	},
	(t) => [index('push_subscriptions_user_idx').on(t.userId)]
);

export const importJobs = pgTable(
	'import_jobs',
	{
		id: id(),
		userId: userRef(),
		source: text().notNull(),
		status: jobStatus().notNull().default('pending'),
		stats: jsonb().$type<Record<string, unknown>>().notNull().default({}),
		unmatched: jsonb().$type<unknown[]>().notNull().default([]),
		error: text(),
		createdAt: createdAt(),
		finishedAt: timestamptz()
	},
	(t) => [
		check(
			'import_jobs_source_check',
			sql`${t.source} IN ('trakt', 'anilist', 'mal', 'goodreads', 'storygraph', 'tvtime', 'letterboxd', 'csv')`
		),
		index('import_jobs_user_idx').on(t.userId, t.createdAt.desc().nullsFirst())
	]
);

// ---------------------------------------------------------------------------
// Provider API cache (TMDB, AniList, Open Library), filled by the worker
// ---------------------------------------------------------------------------
export const providerCache = pgTable(
	'provider_cache',
	{
		key: text().primaryKey(), // e.g. 'anilist:media:154587'
		value: jsonb().notNull(),
		expiresAt: timestamptz().notNull()
	},
	(t) => [index('provider_cache_expires_idx').on(t.expiresAt)]
);
