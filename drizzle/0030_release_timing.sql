ALTER TABLE "notification_settings" ADD COLUMN "release_timing" text DEFAULT 'morning' NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD COLUMN "last_release_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_timing_check" CHECK ("notification_settings"."release_timing" IN ('morning', 'release'));