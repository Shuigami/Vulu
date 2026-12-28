-- "if not exists": the dev database already had these from the branch's own migrations.
CREATE TABLE IF NOT EXISTS "media_redirects" (
	"from_id" bigint PRIMARY KEY NOT NULL,
	"media_id" bigint NOT NULL,
	CONSTRAINT "media_redirects_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
ALTER TABLE "library_entries" ADD COLUMN IF NOT EXISTS "toc" jsonb;--> statement-breakpoint
ALTER TABLE "library_entries" ADD COLUMN IF NOT EXISTS "chapter_marks" jsonb;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "media_redirects_media_idx" ON "media_redirects" USING btree ("media_id");
