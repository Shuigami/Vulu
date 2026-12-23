CREATE TABLE "media_redirects" (
	"from_id" bigint PRIMARY KEY NOT NULL,
	"media_id" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "library_entries" ADD COLUMN "toc" jsonb;--> statement-breakpoint
ALTER TABLE "media_redirects" ADD CONSTRAINT "media_redirects_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_redirects_media_idx" ON "media_redirects" USING btree ("media_id");