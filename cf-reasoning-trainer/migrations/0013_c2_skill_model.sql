ALTER TABLE "training_assignments" DROP CONSTRAINT "training_assignment_rating_range";--> statement-breakpoint
ALTER TABLE "training_days" DROP CONSTRAINT "training_day_band_range";--> statement-breakpoint
ALTER TABLE "training_goals" DROP CONSTRAINT "training_target_range";--> statement-breakpoint
ALTER TABLE "cf_problems" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD COLUMN "strategy" varchar(8) DEFAULT 'rules' NOT NULL;--> statement-breakpoint
ALTER TABLE "training_assignments" ADD COLUMN "reason" varchar(300);--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignment_strategy_valid" CHECK ("training_assignments"."strategy" in ('rules','skill'));--> statement-breakpoint
ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignment_rating_range" CHECK ("training_assignments"."rating" between 800 and 3500);--> statement-breakpoint
ALTER TABLE "training_days" ADD CONSTRAINT "training_day_band_range" CHECK ("training_days"."band" between 800 and 3500);--> statement-breakpoint
ALTER TABLE "training_goals" ADD CONSTRAINT "training_target_range" CHECK ("training_goals"."target_rating" between 800 and 3500);--> statement-breakpoint
-- C2 R9: existing catalog rows have no tags yet, so the next refresh must run regardless of the weekly freshness gate.
UPDATE "cf_catalog_state" SET "refreshed_at" = NULL;
