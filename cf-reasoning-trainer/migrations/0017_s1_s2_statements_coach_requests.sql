CREATE TABLE "cf_images" (
	"url" varchar(600) PRIMARY KEY NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"body" "bytea" NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cf_image_size" CHECK (octet_length("cf_images"."body") <= 3145728),
	CONSTRAINT "cf_image_type" CHECK ("cf_images"."content_type" like 'image/%')
);
--> statement-breakpoint
CREATE TABLE "cf_statements" (
	"contest_id" integer NOT NULL,
	"problem_index" varchar(2) NOT NULL,
	"payload" jsonb NOT NULL,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cf_statements_contest_id_problem_index_pk" PRIMARY KEY("contest_id","problem_index"),
	CONSTRAINT "cf_statement_index" CHECK ("cf_statements"."problem_index" ~ '^[A-Z][0-9]?$')
);
--> statement-breakpoint
CREATE TABLE "coach_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"club_id" integer NOT NULL,
	"student_id" integer NOT NULL,
	"kind" varchar(16) NOT NULL,
	"problem_key" varchar(128),
	"body" varchar(2000) NOT NULL,
	"reply" varchar(4000),
	"replied_by" integer,
	"replied_at" timestamp with time zone,
	"student_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coach_request_kind" CHECK ("coach_requests"."kind" in ('suggestion','request')),
	CONSTRAINT "coach_request_nonempty" CHECK (length(trim("coach_requests"."body")) > 0),
	CONSTRAINT "coach_request_reply" CHECK (("coach_requests"."reply" is null) = ("coach_requests"."replied_at" is null))
);
--> statement-breakpoint
ALTER TABLE "coach_requests" ADD CONSTRAINT "coach_requests_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_requests" ADD CONSTRAINT "coach_requests_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_requests" ADD CONSTRAINT "coach_requests_replied_by_users_id_fk" FOREIGN KEY ("replied_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coach_requests_club_idx" ON "coach_requests" USING btree ("club_id","created_at");--> statement-breakpoint
CREATE INDEX "coach_requests_student_idx" ON "coach_requests" USING btree ("student_id","created_at");