CREATE TABLE "ai_spend" (
	"id" serial PRIMARY KEY NOT NULL,
	"feature" varchar(32) NOT NULL,
	"model" varchar(128) NOT NULL,
	"club_id" integer,
	"reserved_usd" double precision NOT NULL,
	"cost_usd" double precision,
	"status" varchar(16) DEFAULT 'reserved' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "ai_spend_status" CHECK ("ai_spend"."status" in ('reserved','settled','failed','unknown')),
	CONSTRAINT "ai_spend_reserved_nonnegative" CHECK ("ai_spend"."reserved_usd" >= 0),
	CONSTRAINT "ai_spend_cost_nonnegative" CHECK ("ai_spend"."cost_usd" IS NULL OR "ai_spend"."cost_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "resource_recommendations" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"student_id" integer,
	"inputs_hash" varchar(64) NOT NULL,
	"model" varchar(128) NOT NULL,
	"payload" jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_spend" ADD CONSTRAINT "ai_spend_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_recommendations" ADD CONSTRAINT "resource_recommendations_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_recommendations" ADD CONSTRAINT "resource_recommendations_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_recommendations" ADD CONSTRAINT "resource_recommendations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_spend_club_idx" ON "ai_spend" USING btree ("club_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "resource_recommendations_key" ON "resource_recommendations" USING btree ("club_id","inputs_hash");