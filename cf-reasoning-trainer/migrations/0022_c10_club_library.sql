CREATE TABLE "club_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"created_by" integer,
	"title" varchar(120) NOT NULL,
	"url" varchar(500) NOT NULL,
	"topic" varchar(40),
	"note" varchar(300),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_link_url" CHECK ("club_links"."url" ~ '^https?://'),
	CONSTRAINT "club_link_title" CHECK (length(trim("club_links"."title")) > 0)
);
--> statement-breakpoint
ALTER TABLE "club_links" ADD CONSTRAINT "club_links_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_links" ADD CONSTRAINT "club_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "club_links_url_idx" ON "club_links" USING btree ("club_id","url");