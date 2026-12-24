CREATE TABLE "club_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"created_by" integer,
	"kind" varchar(16) NOT NULL,
	"title" varchar(120) NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"location" varchar(200),
	"link" varchar(500),
	"details" varchar(1000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_event_kind" CHECK ("club_events"."kind" in ('meeting','event')),
	CONSTRAINT "club_event_order" CHECK ("club_events"."ends_at" > "club_events"."starts_at"),
	CONSTRAINT "club_event_title" CHECK (length(trim("club_events"."title")) > 0)
);
--> statement-breakpoint
CREATE TABLE "contest_events" (
	"source" varchar(16) NOT NULL,
	"external_id" varchar(64) NOT NULL,
	"name" varchar(200) NOT NULL,
	"url" varchar(200) NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	CONSTRAINT "contest_events_source_external_id_pk" PRIMARY KEY("source","external_id"),
	CONSTRAINT "contest_event_source" CHECK ("contest_events"."source" in ('codeforces','atcoder','codechef','leetcode')),
	CONSTRAINT "contest_event_order" CHECK ("contest_events"."ends_at" > "contest_events"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "contest_sources" (
	"source" varchar(16) PRIMARY KEY NOT NULL,
	"attempted_at" timestamp with time zone,
	"refreshed_at" timestamp with time zone,
	"failing" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "club_events" ADD CONSTRAINT "club_events_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_events" ADD CONSTRAINT "club_events_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_events_club_idx" ON "club_events" USING btree ("club_id","starts_at");--> statement-breakpoint
CREATE INDEX "contest_events_start_idx" ON "contest_events" USING btree ("starts_at");
--> statement-breakpoint
INSERT INTO "contest_sources" ("source") VALUES ('codeforces'),('atcoder'),('codechef'),('leetcode');
