CREATE TABLE "blitz_matches" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"challenger_id" integer NOT NULL,
	"opponent_id" integer NOT NULL,
	"rating" integer NOT NULL,
	"minutes" integer NOT NULL,
	"problem_key" varchar(128),
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"started_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"winner_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blitz_status_valid" CHECK ("blitz_matches"."status" in ('pending','active','finished','declined','cancelled')),
	CONSTRAINT "blitz_minutes_valid" CHECK ("blitz_matches"."minutes" between 10 and 120),
	CONSTRAINT "blitz_rating_valid" CHECK ("blitz_matches"."rating" between 800 and 3500),
	CONSTRAINT "blitz_two_players" CHECK ("blitz_matches"."challenger_id" <> "blitz_matches"."opponent_id")
);
--> statement-breakpoint
CREATE TABLE "club_contests" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"created_by" integer,
	"title" varchar(120) NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"duration_minutes" integer NOT NULL,
	"problem_keys" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_contest_duration" CHECK ("club_contests"."duration_minutes" between 15 and 600)
);
--> statement-breakpoint
CREATE TABLE "club_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"user_id" integer,
	"body" varchar(1000) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_message_nonempty" CHECK (length(trim("club_messages"."body")) > 0)
);
--> statement-breakpoint
CREATE TABLE "practice_workspaces" (
	"user_id" integer NOT NULL,
	"problem_key" varchar(128) NOT NULL,
	"source" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"samples" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practice_workspaces_user_id_problem_key_pk" PRIMARY KEY("user_id","problem_key"),
	CONSTRAINT "practice_source_size" CHECK (length("practice_workspaces"."source") <= 65536),
	CONSTRAINT "practice_notes_size" CHECK (length("practice_workspaces"."notes") <= 20000)
);
--> statement-breakpoint
ALTER TABLE "club_memberships" ADD COLUMN "on_leaderboard" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "color" varchar(16) DEFAULT 'paper' NOT NULL;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "wallpaper" varchar(16) DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "sheets" ADD COLUMN "sticker" varchar(16) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "training_goals" ADD COLUMN "focus_tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "appearance" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "blitz_matches" ADD CONSTRAINT "blitz_matches_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blitz_matches" ADD CONSTRAINT "blitz_matches_challenger_id_users_id_fk" FOREIGN KEY ("challenger_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blitz_matches" ADD CONSTRAINT "blitz_matches_opponent_id_users_id_fk" FOREIGN KEY ("opponent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blitz_matches" ADD CONSTRAINT "blitz_matches_winner_id_users_id_fk" FOREIGN KEY ("winner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_contests" ADD CONSTRAINT "club_contests_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_contests" ADD CONSTRAINT "club_contests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_messages" ADD CONSTRAINT "club_messages_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_messages" ADD CONSTRAINT "club_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_workspaces" ADD CONSTRAINT "practice_workspaces_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blitz_club_idx" ON "blitz_matches" USING btree ("club_id","id");--> statement-breakpoint
CREATE INDEX "club_contests_club_idx" ON "club_contests" USING btree ("club_id","starts_at");--> statement-breakpoint
CREATE INDEX "club_messages_club_idx" ON "club_messages" USING btree ("club_id","id");