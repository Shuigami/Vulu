CREATE TABLE "challenges" (
	"user_id" uuid NOT NULL,
	"year" smallint NOT NULL,
	"type" "media_type" NOT NULL,
	"goal" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenges_pkey" PRIMARY KEY("user_id","year","type"),
	CONSTRAINT "challenges_goal_check" CHECK ("challenges"."goal" BETWEEN 1 AND 10000)
);
--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;