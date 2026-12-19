CREATE TABLE "sheet_item_checks" (
	"item_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sheet_item_checks_item_id_user_id_pk" PRIMARY KEY("item_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "sheet_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"sheet_id" integer NOT NULL,
	"position" integer NOT NULL,
	"url" varchar(500) NOT NULL,
	"title" varchar(200) NOT NULL,
	"note" varchar(500),
	"contest_id" integer,
	"problem_index" varchar(8),
	CONSTRAINT "sheet_item_position_range" CHECK ("sheet_items"."position" between 1 and 500),
	CONSTRAINT "sheet_item_cf_pair" CHECK (("sheet_items"."contest_id" is null) = ("sheet_items"."problem_index" is null))
);
--> statement-breakpoint
CREATE TABLE "sheets" (
	"id" serial PRIMARY KEY NOT NULL,
	"owner_id" integer NOT NULL,
	"title" varchar(120) NOT NULL,
	"source_name" varchar(200) DEFAULT '' NOT NULL,
	"club_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sheet_item_checks" ADD CONSTRAINT "sheet_item_checks_item_id_sheet_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."sheet_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_item_checks" ADD CONSTRAINT "sheet_item_checks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheet_items" ADD CONSTRAINT "sheet_items_sheet_id_sheets_id_fk" FOREIGN KEY ("sheet_id") REFERENCES "public"."sheets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheets" ADD CONSTRAINT "sheets_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheets" ADD CONSTRAINT "sheets_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sheet_item_checks_user_idx" ON "sheet_item_checks" USING btree ("user_id","checked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sheet_items_position_idx" ON "sheet_items" USING btree ("sheet_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "sheet_items_url_idx" ON "sheet_items" USING btree ("sheet_id","url");--> statement-breakpoint
CREATE INDEX "sheets_owner_idx" ON "sheets" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "sheets_club_idx" ON "sheets" USING btree ("club_id");