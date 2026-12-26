-- Shows whose usual runtime counted the specials (Game of Thrones: 6 min): the median of the
-- numbered episodes, as storeEpisodes now computes it.
UPDATE "media" m SET "runtime_minutes" = r.minutes
FROM (
	SELECT "media_id", percentile_disc(0.5) WITHIN GROUP (ORDER BY "runtime_minutes")::int AS minutes
	FROM "episodes"
	WHERE "absolute_number" IS NOT NULL AND "runtime_minutes" > 0
	GROUP BY "media_id"
) r
WHERE r."media_id" = m."id" AND m."type" = 'tv' AND m."runtime_minutes" IS DISTINCT FROM r.minutes;--> statement-breakpoint
-- Screen time already logged without a runtime, or from a wrong one: the episodes covered
-- (setEpisodeMinutes in library.ts).
UPDATE "activity_events" a SET "minutes" = coalesce((
	SELECT CASE WHEN count(coalesce(e."runtime_minutes", m."runtime_minutes")) = a."amount"
		THEN sum(coalesce(e."runtime_minutes", m."runtime_minutes")) END
	FROM "episodes" e
	WHERE e."media_id" = a."media_id"
	AND e."absolute_number" > coalesce(a."progress_after", a."amount") - a."amount"
	AND e."absolute_number" <= coalesce(a."progress_after", a."amount")
), m."runtime_minutes" * a."amount", a."minutes")
FROM "media" m
WHERE m."id" = a."media_id" AND a."kind" = 'episode' AND a."amount" > 0
AND (a."minutes" IS NULL OR m."type" = 'tv');
