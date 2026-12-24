CREATE TABLE "blog_images" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"body" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_posts" (
	"source" varchar(32) NOT NULL,
	"url" varchar(500) NOT NULL,
	"title" varchar(200) NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"image_url" varchar(1000),
	"image_key" varchar(64),
	CONSTRAINT "blog_posts_source_url_pk" PRIMARY KEY("source","url"),
	CONSTRAINT "blog_post_url" CHECK ("blog_posts"."url" ~ '^https://')
);
--> statement-breakpoint
CREATE TABLE "blog_sources" (
	"source" varchar(32) PRIMARY KEY NOT NULL,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"refreshed_at" timestamp with time zone,
	"failing" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheet_clubs" (
	"sheet_id" integer NOT NULL,
	"club_id" integer NOT NULL,
	CONSTRAINT "sheet_clubs_sheet_id_club_id_pk" PRIMARY KEY("sheet_id","club_id")
);
--> statement-breakpoint
ALTER TABLE "sheets" DROP CONSTRAINT "sheets_club_id_clubs_id_fk";
--> statement-breakpoint
DROP INDEX "sheets_club_idx";--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_source_blog_sources_source_fk" FOREIGN KEY ("source") REFERENCES "public"."blog_sources"("source") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_clubs" ADD CONSTRAINT "sheet_clubs_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_clubs" ADD CONSTRAINT "sheet_clubs_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blog_posts_image_idx" ON "blog_posts" USING btree ("image_key");--> statement-breakpoint
CREATE INDEX "sheet_clubs_club_idx" ON "sheet_clubs" USING btree ("club_id");--> statement-breakpoint
-- Keep every existing share before the single-club column goes.
INSERT INTO "sheet_clubs" ("sheet_id","club_id") SELECT "id","club_id" FROM "sheets" WHERE "club_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "sheets" DROP COLUMN "club_id";