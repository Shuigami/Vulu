CREATE TABLE "dismissed_works" (
	"user_id" uuid NOT NULL,
	"provider" "provider" NOT NULL,
	"external_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dismissed_works_pkey" PRIMARY KEY("user_id","provider","external_id")
);
--> statement-breakpoint
ALTER TABLE "dismissed_works" ADD CONSTRAINT "dismissed_works_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;