ALTER TABLE "library_entries" ADD COLUMN "book_unit" text;--> statement-breakpoint
ALTER TABLE "library_entries" ADD COLUMN "edition" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "book_unit" text DEFAULT 'pages' NOT NULL;--> statement-breakpoint
ALTER TABLE "library_entries" ADD CONSTRAINT "library_entries_book_unit_check" CHECK ("library_entries"."book_unit" IN ('pages', 'chapters'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_book_unit_check" CHECK ("users"."book_unit" IN ('pages', 'chapters'));