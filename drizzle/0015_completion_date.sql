CREATE TYPE "public"."date_precision" AS ENUM('day', 'month', 'year', 'unknown');--> statement-breakpoint
ALTER TABLE "activity_events" ADD COLUMN "precision" date_precision;--> statement-breakpoint
ALTER TABLE "library_entries" ADD COLUMN "completed_precision" date_precision DEFAULT 'day' NOT NULL;--> statement-breakpoint
ALTER TABLE "library_entries" ADD COLUMN "completed_at_release" boolean DEFAULT false NOT NULL;