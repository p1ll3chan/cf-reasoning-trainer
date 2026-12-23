CREATE TABLE "cf_statement_captures" (
	"user_id" integer NOT NULL,
	"contest_id" integer NOT NULL,
	"problem_index" varchar(2) NOT NULL,
	"payload" jsonb NOT NULL,
	"extension_version" varchar(20) NOT NULL,
	"captured_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cf_statement_captures_user_id_contest_id_problem_index_pk" PRIMARY KEY("user_id","contest_id","problem_index"),
	CONSTRAINT "cf_statement_capture_index" CHECK ("cf_statement_captures"."problem_index" ~ '^[A-Z][0-9]?$')
);
--> statement-breakpoint
ALTER TABLE "cf_statement_captures" ADD CONSTRAINT "cf_statement_captures_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;