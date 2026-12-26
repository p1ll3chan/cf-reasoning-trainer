CREATE TABLE "club_announcements" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"created_by" integer,
	"title" varchar(120) NOT NULL,
	"body" varchar(2000),
	"top_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_announcement_title" CHECK (length(trim("club_announcements"."title")) > 0)
);
--> statement-breakpoint
ALTER TABLE "club_memberships" ADD COLUMN "announcement_seen_id" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "club_announcements" ADD CONSTRAINT "club_announcements_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_announcements" ADD CONSTRAINT "club_announcements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_announcements_club_idx" ON "club_announcements" USING btree ("club_id","id");