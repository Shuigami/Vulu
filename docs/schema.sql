-- Vulu — schéma PostgreSQL de la V1
-- Films, séries, anime, mangas, livres dans un catalogue unique.
-- Authentification : Better Auth utilise la table users (name -> display_name,
-- image -> avatar_url) et les tables sessions, accounts et verifications.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS citext;

-- unaccent() n'est pas IMMUTABLE : wrapper pour pouvoir l'indexer
CREATE OR REPLACE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
CREATE TYPE media_type     AS ENUM ('movie', 'tv', 'anime', 'manga', 'book');
CREATE TYPE release_status AS ENUM ('announced', 'releasing', 'finished', 'cancelled', 'hiatus');
CREATE TYPE provider       AS ENUM ('tmdb', 'imdb', 'tvdb', 'anilist', 'mal', 'mangaupdates',
                                    'openlibrary', 'isbn13', 'google_books', 'hardcover');
CREATE TYPE entry_status   AS ENUM ('planned', 'in_progress', 'completed', 'paused', 'dropped');
CREATE TYPE event_kind     AS ENUM ('episode', 'chapter', 'volume', 'pages', 'started',
                                    'completed', 'rated', 'status_changed');
CREATE TYPE event_source   AS ENUM ('manual', 'jellyfin', 'plex', 'import', 'api');
CREATE TYPE date_precision AS ENUM ('day', 'month', 'year', 'unknown');  -- datation d'une fin (#102)
CREATE TYPE visibility     AS ENUM ('private', 'unlisted', 'public');
CREATE TYPE job_status     AS ENUM ('pending', 'running', 'done', 'failed');

-- ---------------------------------------------------------------------------
-- Utilisateurs
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext NOT NULL UNIQUE,
  username      citext NOT NULL UNIQUE CHECK (username ~ '^[a-zA-Z0-9_]{3,30}$'),
  display_name  text,
  avatar_url    text,
  locale        text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'fr')),  -- langue de l'interface
  rating_scale  smallint NOT NULL DEFAULT 5 CHECK (rating_scale IN (5, 10, 100)),
  spoilers      text NOT NULL DEFAULT 'blur'      -- épisodes non vus floutés (#125)
                CHECK (spoilers IN ('off', 'blur', 'titles')),
  book_unit     text NOT NULL DEFAULT 'pages'     -- livres suivis par page ou par chapitre (#167)
                CHECK (book_unit IN ('pages', 'chapters')),
  profile_visibility visibility NOT NULL DEFAULT 'public',
  favorite_order bigint[] NOT NULL DEFAULT '{}',       -- ordre des favoris sur le profil (ids de media)
  library_views jsonb NOT NULL DEFAULT '[]',           -- vues enregistrées de la bibliothèque [{name, query}]
  calendar_token text UNIQUE,                          -- secret de l'adresse du flux iCalendar, NULL : pas de flux
  social_seen_at timestamptz NOT NULL DEFAULT now(),   -- cloche : ce que les autres ont fait depuis est nouveau
  plan          text NOT NULL DEFAULT 'free',          -- prêt pour le freemium
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  email_verified boolean NOT NULL DEFAULT false        -- Better Auth
);

-- ---------------------------------------------------------------------------
-- Authentification (Better Auth)
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  ip_address  text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- Une ligne par méthode de connexion ; provider_id 'credential' porte le hash du mot de passe
CREATE TABLE accounts (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider_id               text NOT NULL,
  account_id                text NOT NULL,
  access_token              text,
  refresh_token             text,
  id_token                  text,
  access_token_expires_at   timestamptz,
  refresh_token_expires_at  timestamptz,
  scope                     text,
  password                  text,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX accounts_user_idx ON accounts (user_id);

CREATE TABLE verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  text NOT NULL,
  value       text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifications_identifier_idx ON verifications (identifier);

-- Bêta sur invitation : l'inscription (mot de passe ou OAuth) exige un e-mail invité
-- Avatars envoyés par les utilisateurs (redimensionnés à 256 px par le navigateur),
-- servis sur /avatars/<id utilisateur>. En base pour être inclus dans le pg_dump nocturne.
CREATE TABLE avatars (
  user_id       uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  content_type  text NOT NULL,
  data          bytea NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invites (
  email       citext PRIMARY KEY,
  invited_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  used_at     timestamptz
);

-- ---------------------------------------------------------------------------
-- Catalogue (alimenté à la demande depuis TMDB / AniList / Open Library)
-- ---------------------------------------------------------------------------
CREATE TABLE media (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type               media_type NOT NULL,
  title              text NOT NULL,             -- titre d'affichage (locale par défaut)
  original_title     text,
  overview           text,
  status             release_status,
  start_date         date,
  end_date           date,
  poster_url         text,                      -- URL du CDN source, pas de réhébergement
  backdrop_url       text,
  runtime_minutes    integer,                   -- film, ou durée moyenne d'un épisode
  -- Unités de progression : épisodes (tv/anime), chapitres (manga), pages (livre)
  total_units        integer CHECK (total_units >= 0),
  -- Unité secondaire : volumes (manga), saisons (tv/anime)
  total_units_secondary integer CHECK (total_units_secondary >= 0),
  is_adult           boolean NOT NULL DEFAULT false,
  extra              jsonb NOT NULL DEFAULT '{}'::jsonb,   -- champs propres à un type (auteurs, studio, ISBN10…)
  last_synced_at     timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_type_idx        ON media (type);
CREATE INDEX media_sync_queue_idx  ON media (last_synced_at) WHERE status IN ('releasing', 'announced');

-- Identifiants chez les fournisseurs : dédoublonnage et correspondances TMDB <-> AniList <-> MAL
CREATE TABLE media_external_ids (
  media_id     bigint NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  provider     provider NOT NULL,
  external_id  text NOT NULL,
  is_primary   boolean NOT NULL DEFAULT false,   -- source de vérité pour la synchro
  PRIMARY KEY (provider, external_id)
);
CREATE INDEX media_external_ids_media_idx ON media_external_ids (media_id);
CREATE UNIQUE INDEX media_one_primary_source ON media_external_ids (media_id) WHERE is_primary;

-- Titres alternatifs (romaji, natif, anglais, français…) pour la recherche
CREATE TABLE media_titles (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  media_id  bigint NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  title     text NOT NULL,
  locale    text,            -- 'fr', 'en', 'ja-Latn', 'ja'…
  UNIQUE (media_id, title)
);
CREATE INDEX media_titles_trgm_idx ON media_titles USING gin (f_unaccent(lower(title)) gin_trgm_ops);

-- Œuvres fusionnées dans une autre (notices en double d'un même livre) : leurs anciens liens y mènent
CREATE TABLE media_redirects (
  from_id   bigint PRIMARY KEY,
  media_id  bigint NOT NULL REFERENCES media (id) ON DELETE CASCADE
);
CREATE INDEX media_redirects_media_idx ON media_redirects (media_id);

CREATE TABLE genres (
  id    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug  text NOT NULL UNIQUE,
  name  text NOT NULL
);
CREATE TABLE media_genres (
  media_id  bigint  NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  genre_id  integer NOT NULL REFERENCES genres (id) ON DELETE CASCADE,
  PRIMARY KEY (media_id, genre_id)
);

-- Saisons et épisodes (tv et anime) : suivi par épisode et calendrier des sorties
CREATE TABLE seasons (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  media_id       bigint NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  number         integer NOT NULL,           -- 0 = épisodes spéciaux
  title          text,
  air_date       date,
  episode_count  integer,
  poster_url     text,
  anilist_id     text,                       -- franchises d'anime : une saison = une entrée AniList
  status         release_status,
  UNIQUE (media_id, number)
);

CREATE TABLE episodes (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  media_id         bigint NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  season_id        bigint REFERENCES seasons (id) ON DELETE CASCADE,
  number           integer NOT NULL,         -- numéro dans la saison
  absolute_number  integer,                  -- numérotation absolue (anime)
  title            text,
  air_date         timestamptz,
  runtime_minutes  integer,
  overview         text,
  still_url        text,                     -- image hot-linkée depuis le CDN du fournisseur
  credits          jsonb,                    -- TMDB : réalisation, scénario, invités, puis réguliers (#160)
  UNIQUE (season_id, number)
);
CREATE INDEX episodes_media_idx    ON episodes (media_id, absolute_number);
CREATE INDEX episodes_calendar_idx ON episodes (air_date);
-- Épisodes d'anime sans saison : uniques par œuvre (deux NULL ne se gênent pas dans UNIQUE)
CREATE UNIQUE INDEX episodes_media_id_number_no_season_key ON episodes (media_id, number) WHERE season_id IS NULL;

-- ---------------------------------------------------------------------------
-- Bibliothèque de l'utilisateur
-- ---------------------------------------------------------------------------
CREATE TABLE library_entries (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id             uuid   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  media_id            bigint NOT NULL REFERENCES media (id) ON DELETE RESTRICT,
  status              entry_status NOT NULL DEFAULT 'planned',
  score               smallint CHECK (score BETWEEN 0 AND 100),  -- stocké sur 100, affiché selon users.rating_scale
  progress            integer NOT NULL DEFAULT 0 CHECK (progress >= 0),            -- épisodes / chapitres / pages
  progress_secondary  integer NOT NULL DEFAULT 0 CHECK (progress_secondary >= 0),  -- volumes / saisons
  repeat_count        integer NOT NULL DEFAULT 0,  -- revisionnages / relectures
  total_units_override integer CHECK (total_units_override >= 0),  -- total dans l'unité de l'entrée : pages de l'édition lue (#85), chapitres (#167)
  book_unit           text CHECK (book_unit IN ('pages', 'chapters')),  -- livres (#167) : NULL = pages, figé à l'ajout
  edition             jsonb,                  -- livres (#168) : édition Open Library lue (couverture, titre, pages)
  cover_url           text,                   -- livres : photo de son exemplaire (entry_covers), /covers/<id>?v=
  toc                 jsonb,                  -- livres : chapitres lus dans l'EPUB du lecteur, avant ceux de l'œuvre (media.extra.toc)
  chapter_marks       jsonb,                  -- livres : fins de chapitre posées par le lecteur, [{n, end}] (sans table des matières placée)
  started_on          date,
  completed_on        date,                   -- 1er du mois / de l'année selon la précision, NULL si inconnue
  completed_precision date_precision NOT NULL DEFAULT 'day',
  completed_at_release boolean NOT NULL DEFAULT false,  -- « vu à sa sortie »
  review              text,
  review_spoiler      boolean NOT NULL DEFAULT false,  -- critique masquée chez les autres jusqu'au clic
  notes               text,                   -- privées
  is_favorite         boolean NOT NULL DEFAULT false,
  is_private          boolean NOT NULL DEFAULT false,
  not_interested      boolean NOT NULL DEFAULT false,  -- sorties masquées (#140), statut inchangé
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, media_id)
);
CREATE INDEX library_user_status_idx ON library_entries (user_id, status, updated_at DESC);
CREATE INDEX library_media_idx       ON library_entries (media_id);

-- Livres : photo de l'exemplaire du lecteur (library_entries.cover_url), comme avatars
CREATE TABLE entry_covers (
  entry_id      bigint PRIMARY KEY REFERENCES library_entries (id) ON DELETE CASCADE,
  content_type  text NOT NULL,
  data          bytea NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- « Pas pour moi » sur une suggestion (#176) : écartée des étagères de l'accueil, par id fournisseur
CREATE TABLE dismissed_works (
  user_id      uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  provider     provider    NOT NULL,
  external_id  text        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider, external_id)
);

-- Épisodes vus individuellement (permet de sauter des épisodes, contrairement au seul compteur)
CREATE TABLE episode_views (
  user_id     uuid   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  episode_id  bigint NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  viewed_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, episode_id, viewed_at)
);

-- Note par épisode, en plus de la note de l'œuvre (pas d'événement dans le fil)
CREATE TABLE episode_ratings (
  user_id     uuid     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  episode_id  bigint   NOT NULL REFERENCES episodes (id) ON DELETE CASCADE,
  score       smallint NOT NULL CHECK (score BETWEEN 0 AND 100),  -- stocké sur 100
  rated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, episode_id)
);
CREATE INDEX episode_ratings_episode_idx ON episode_ratings (episode_id);

-- Journal d'activité : historique, statistiques, rétrospective annuelle
CREATE TABLE activity_events (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      uuid   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  media_id     bigint NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  episode_id   bigint REFERENCES episodes (id) ON DELETE SET NULL,
  kind         event_kind NOT NULL,
  amount       integer,                       -- ex. +3 chapitres, +40 pages
  progress_after integer,                     -- progression atteinte (#157), pour le journal
  minutes      integer,                       -- temps estimé, pour les stats
  source       event_source NOT NULL DEFAULT 'manual',
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  -- Fin datée après coup : NULL = l'instant même ; 'unknown' garde l'instant de saisie,
  -- hors graphiques mensuels et fils d'activité
  precision    date_precision,
  -- Dédoublonnage des webhooks Jellyfin/Plex et des imports rejoués
  dedup_key    text,
  UNIQUE (user_id, dedup_key)
);
CREATE INDEX activity_user_time_idx ON activity_events (user_id, occurred_at DESC);

-- ---------------------------------------------------------------------------
-- Social : abonnements (sans validation ; un profil 'private' n'est visible que de son auteur)
-- ---------------------------------------------------------------------------
CREATE TABLE follows (
  follower_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id),
  CONSTRAINT follows_not_self CHECK (follower_id <> followee_id)
);
CREATE INDEX follows_followee_idx ON follows (followee_id);

-- J'aime sur les critiques écrites (la critique est library_entries.review)
CREATE TABLE review_likes (
  user_id    uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entry_id   bigint NOT NULL REFERENCES library_entries(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, entry_id)
);
CREATE INDEX review_likes_entry_idx ON review_likes (entry_id);

-- Réactions (une par utilisateur et événement) et commentaires sur le fil (#80)
CREATE TABLE event_reactions (
  user_id    uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id   bigint NOT NULL REFERENCES activity_events(id) ON DELETE CASCADE,
  emoji      text   NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_id)
);
CREATE INDEX event_reactions_event_idx ON event_reactions (event_id);

CREATE TABLE event_comments (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id   bigint NOT NULL REFERENCES activity_events(id) ON DELETE CASCADE,
  user_id    uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       text   NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_comments_event_idx ON event_comments (event_id, created_at);

-- ---------------------------------------------------------------------------
-- Listes personnalisées
-- ---------------------------------------------------------------------------
CREATE TABLE lists (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name         text NOT NULL,
  description  text,
  visibility   visibility NOT NULL DEFAULT 'private',
  is_ranked    boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lists_user_idx ON lists (user_id);

CREATE TABLE list_items (
  list_id   bigint NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  media_id  bigint NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  position  integer NOT NULL,
  note      text,
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (list_id, media_id)
);

-- Likes sur les listes (#83)
CREATE TABLE list_likes (
  user_id    uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_id    bigint NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, list_id)
);
CREATE INDEX list_likes_list_idx ON list_likes (list_id);

-- ---------------------------------------------------------------------------
-- Intégrations et imports
-- ---------------------------------------------------------------------------
CREATE TABLE integrations (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('jellyfin', 'plex', 'anilist', 'mal', 'trakt')),
  webhook_token   text UNIQUE,                -- jeton aléatoire dans l'URL du webhook
  credentials     bytea,                      -- jetons OAuth chiffrés côté application
  settings        jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled         boolean NOT NULL DEFAULT true,
  last_synced_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind)
);

-- Notifications de sorties : épisodes du jour des œuvres suivies, envoyés le matin par le worker
CREATE TABLE notification_settings (
  user_id           uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  release_email     boolean NOT NULL DEFAULT false,
  release_timing    text NOT NULL DEFAULT 'morning'     -- push : tout le matin, ou à l'heure de sortie connue
                    CHECK (release_timing IN ('morning', 'release')),
  last_release_day  date,                     -- jour (Paris) de la dernière notification, envoyée une fois
  social_off        text[] NOT NULL DEFAULT '{}',       -- notifications sociales coupées : follow, comment, reaction, list_like, review_like
  last_release_at   timestamptz               -- épisodes déjà annoncés à leur sortie jusqu'à cet instant
);

-- Défi annuel (#81) : un objectif d'œuvres terminées par type de média et par année
CREATE TABLE challenges (
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  year        smallint NOT NULL,
  type        media_type NOT NULL,
  goal        integer NOT NULL CHECK (goal BETWEEN 1 AND 10000),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, year, type)
);

-- Abonnements web push, un par navigateur ou application installée
CREATE TABLE push_subscriptions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint    text NOT NULL UNIQUE,
  p256dh      text NOT NULL,                  -- clé publique du navigateur (base64url)
  auth        text NOT NULL,                  -- secret d'authentification (base64url)
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

CREATE TABLE import_jobs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  source       text NOT NULL CHECK (source IN ('trakt', 'anilist', 'mal', 'goodreads',
                                               'storygraph', 'tvtime', 'letterboxd', 'csv')),
  status       job_status NOT NULL DEFAULT 'pending',
  stats        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {"imported": 812, "unmatched": 14}
  unmatched    jsonb NOT NULL DEFAULT '[]'::jsonb,   -- lignes à rattacher à la main
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
CREATE INDEX import_jobs_user_idx ON import_jobs (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Cache des réponses des fournisseurs (rempli par le worker, purgé chaque jour)
-- ---------------------------------------------------------------------------
CREATE TABLE provider_cache (
  key         text PRIMARY KEY,          -- ex. 'anilist:media:154587'
  value       jsonb NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX provider_cache_expires_idx ON provider_cache (expires_at);

-- ---------------------------------------------------------------------------
-- Maintien de updated_at
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER users_touch   BEFORE UPDATE ON users           FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER media_touch   BEFORE UPDATE ON media           FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER library_touch BEFORE UPDATE ON library_entries FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER lists_touch   BEFORE UPDATE ON lists           FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
