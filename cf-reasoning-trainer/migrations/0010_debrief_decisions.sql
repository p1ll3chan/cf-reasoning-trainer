CREATE TABLE "training_debrief_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" integer NOT NULL,
	"analysis_id" uuid NOT NULL,
	"analysis_hash" varchar(64) NOT NULL,
	"decision" varchar(8) NOT NULL,
	"rationale" text NOT NULL,
	"concepts" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_debrief_decisions_decision_check" CHECK ("training_debrief_decisions"."decision" in ('accept','reject'))
);
--> statement-breakpoint
ALTER TABLE "training_debrief_decisions" ADD CONSTRAINT "training_debrief_decisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_debrief_decisions" ADD CONSTRAINT "training_debrief_decisions_analysis_id_reasoning_analysis_versions_id_fk" FOREIGN KEY ("analysis_id") REFERENCES "public"."reasoning_analysis_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_debrief_decisions_user_idx" ON "training_debrief_decisions" USING btree ("user_id","analysis_id","created_at");